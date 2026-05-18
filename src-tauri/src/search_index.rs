use nucleo_matcher::{
    pattern::{CaseMatching, Normalization, Pattern},
    Config, Matcher, Utf32Str,
};
use serde::Serialize;
use walkdir::WalkDir;

use crate::config::FuzzyFinderConfig;

// ── Public result type ─────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize)]
pub struct SearchResult {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    /// Parent directory path so the frontend can navigate directly without splitting the string
    /// (フロントエンドが文字列分割なしにそのまま移動できるよう親ディレクトリパスを持つ)
    pub parent_path: String,
    pub score: u32,
    /// Color label for folder icon tinting; enriched by commands.rs after scoring
    /// (フォルダアイコン色指定; スコアリング後にcommands.rsでenrichされる)
    pub color_label: String,
}

// ── Internal index entry ───────────────────────────────────────────────────────

#[derive(Debug, Clone)]
pub struct IndexedEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub parent_path: String,
    /// Number of path components, used to surface shallower results first among equal scores
    /// (スコアが同じ場合に浅いパスを優先するためのコンポーネント数)
    pub depth: usize,
}

// ── Fingerprint for cache invalidation ────────────────────────────────────────

/// Snapshot of the config values that affect which files are indexed.
/// When the config changes the index must be rebuilt.
/// (インデックス対象に影響する設定値のスナップショット。変更時に再ビルドが必要)
#[derive(Debug, Clone, PartialEq, Eq)]
struct IndexFingerprint {
    search_dirs: Vec<String>,
    max_depth: usize,
}

impl IndexFingerprint {
    fn from_config(config: &FuzzyFinderConfig) -> Self {
        Self {
            search_dirs: config.search_dirs.clone(),
            max_depth: config.max_depth,
        }
    }
}

// ── SearchIndex ────────────────────────────────────────────────────────────────

pub struct SearchIndex {
    entries: Vec<IndexedEntry>,
    fingerprint: Option<IndexFingerprint>,
    /// Reusing the Matcher avoids re-allocating its ~135 KB scratch buffer on every search
    /// (Matcherを再利用することで毎回の検索でscratch bufferを再確保しない)
    matcher: Matcher,
}

impl SearchIndex {
    pub fn new() -> Self {
        Self {
            entries: Vec::new(),
            fingerprint: None,
            matcher: Matcher::new(Config::DEFAULT),
        }
    }

    /// Returns true when the index already covers the given config and does not need rebuilding
    /// (すでに同じ設定でインデックス済みならtrueを返してウォークをスキップする)
    pub fn is_fresh_for(&self, config: &FuzzyFinderConfig) -> bool {
        self.fingerprint
            .as_ref()
            .map_or(false, |fp| *fp == IndexFingerprint::from_config(config))
    }

    pub fn store(&mut self, entries: Vec<IndexedEntry>, config: &FuzzyFinderConfig) {
        self.entries = entries;
        self.fingerprint = Some(IndexFingerprint::from_config(config));
    }

    pub fn entry_count(&self) -> usize {
        self.entries.len()
    }

    /// Score every indexed entry against `query` and return the top `max` results by score.
    /// nucleo-matcher is CPU-bound but fast enough (~a few ms for 100k entries) that a
    /// dedicated thread is unnecessary for interactive use.
    /// (nucleo-matcherはCPUバウンドだがインタラクティブ用途なら専用スレッドは不要)
    pub fn search(&mut self, query: &str, max: usize, current_dir: &str) -> Vec<SearchResult> {
        if query.is_empty() {
            // Return the first `max` entries unsorted when there is no query so the user sees
            // something immediately on open without waiting for scoring
            // (クエリ未入力時はスコアリングなしで先頭 max 件を即返す)
            return self
                .entries
                .iter()
                .take(max)
                .map(|e| SearchResult {
                    name: e.name.clone(),
                    path: e.path.clone(),
                    is_dir: e.is_dir,
                    parent_path: e.parent_path.clone(),
                    score: 0,
                    color_label: String::new(),
                })
                .collect();
        }

        let pattern = Pattern::parse(query, CaseMatching::Smart, Normalization::Smart);

        let mut scored: Vec<(u32, usize)> = self
            .entries
            .iter()
            .enumerate()
            .filter_map(|(i, entry)| {
                let mut buf = Vec::new();
                let haystack = Utf32Str::new(&entry.name, &mut buf);
                pattern
                    .score(haystack, &mut self.matcher)
                    .map(|score| (score, i))
            })
            .collect();

        // Entries in the current directory are surfaced first so the user finds nearby files
        // immediately, then fall back to score and depth for everything else
        // (現在ディレクトリのエントリを最優先し、次にスコア降順・深さ昇順で並べる)
        scored.sort_unstable_by(|a, b| {
            let a_local = self.entries[a.1].parent_path == current_dir;
            let b_local = self.entries[b.1].parent_path == current_dir;
            b_local.cmp(&a_local)
                .then_with(|| b.0.cmp(&a.0))
                .then_with(|| self.entries[a.1].depth.cmp(&self.entries[b.1].depth))
        });
        scored.truncate(max);

        scored
            .into_iter()
            .map(|(score, i)| {
                let e = &self.entries[i];
                SearchResult {
                    name: e.name.clone(),
                    path: e.path.clone(),
                    is_dir: e.is_dir,
                    parent_path: e.parent_path.clone(),
                    score,
                    color_label: String::new(),
                }
            })
            .collect()
    }
}

// ── Path collection (called from spawn_blocking in commands.rs) ────────────────

/// Walk the configured directories and return all non-hidden entries.
/// This runs in a blocking thread; it must not hold any Mutex.
/// (blocking threadで実行するためMutexを保持してはいけない)
pub fn collect_paths(config: &FuzzyFinderConfig) -> Vec<IndexedEntry> {
    let mut entries = Vec::new();

    for dir in &config.search_dirs {
        let walker = WalkDir::new(dir)
            .min_depth(1)
            .max_depth(config.max_depth)
            .follow_links(false)
            .into_iter();

        for entry in walker.filter_map(|e| e.ok()) {
            // Skip dot-files and dot-directories to keep the index focused on user content
            // (ドットファイル/ディレクトリをスキップしてユーザーコンテンツに絞る)
            if entry
                .file_name()
                .to_string_lossy()
                .starts_with('.')
            {
                continue;
            }

            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            let is_dir = entry.file_type().is_dir();
            let parent_path = path
                .parent()
                .and_then(|p| p.to_str())
                .unwrap_or("")
                .to_string();
            let depth = path.components().count();

            entries.push(IndexedEntry {
                name,
                path: path.to_string_lossy().to_string(),
                is_dir,
                parent_path,
                depth,
            });
        }
    }

    entries
}
