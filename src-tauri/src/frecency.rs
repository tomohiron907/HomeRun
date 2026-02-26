use std::collections::HashMap;
use std::env;
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

// Cap per-path history to bound memory and JSON size (メモリとJSONサイズを抑えるためパスごとの上限を設定)
const MAX_TIMESTAMPS_PER_PATH: usize = 100;
// Cap total paths to prevent unbounded growth from one-off accesses
// (一度しかアクセスしないパスが溜まり続けないよう総パス数の上限を設定)
const MAX_PATHS: usize = 2000;

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct FrecencyStore {
    data: HashMap<String, Vec<u64>>,
}

impl FrecencyStore {
    /// Load from ~/.config/HomeRun/frecency.json; returns empty store on any error
    /// so a missing or corrupt file never prevents the app from starting
    /// (ファイルがない・壊れているときもクラッシュせず空ストアで起動できるようにする)
    pub fn load() -> Self {
        let path = frecency_path();
        let raw = match fs::read_to_string(&path) {
            Ok(s) => s,
            Err(_) => return Self::default(),
        };
        serde_json::from_str(&raw).unwrap_or_default()
    }

    /// Persist to disk; errors are logged but not propagated because frecency is
    /// best-effort — the app should never fail just because the history file is unwritable
    /// (履歴ファイルの書き込み失敗でアプリをクラッシュさせないためエラーはeprintlnのみ)
    pub fn save(&self) {
        let path = frecency_path();
        if let Some(dir) = path.parent() {
            if fs::create_dir_all(dir).is_err() {
                eprintln!("[HomeRun] frecency: could not create config dir");
                return;
            }
        }
        match serde_json::to_string(&self) {
            Ok(json) => {
                if let Err(e) = fs::write(&path, json) {
                    eprintln!("[HomeRun] frecency: write error: {e}");
                }
            }
            Err(e) => eprintln!("[HomeRun] frecency: serialize error: {e}"),
        }
    }

    /// Record one access to `path` at the current Unix second.
    /// Enforces per-path and total-path caps after insertion.
    pub fn record(&mut self, path: &str) {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();

        let timestamps = self.data.entry(path.to_string()).or_default();
        timestamps.push(now);

        // Drop the oldest entries when the per-path cap is exceeded
        if timestamps.len() > MAX_TIMESTAMPS_PER_PATH {
            let overflow = timestamps.len() - MAX_TIMESTAMPS_PER_PATH;
            timestamps.drain(0..overflow);
        }

        // Remove the lowest-scoring path when the global cap is exceeded
        if self.data.len() > MAX_PATHS {
            self.prune();
        }
    }

    /// Compute the frecency score for `path` using z-shell style aging weights.
    /// Returns 0.0 for unknown paths so they sort last in descending order.
    pub fn score(&self, path: &str) -> f64 {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();

        let timestamps = match self.data.get(path) {
            Some(ts) => ts,
            None => return 0.0,
        };

        timestamps.iter().map(|&ts| age_weight(now, ts)).sum()
    }

    /// Remove the single path with the lowest frecency score to make room for a new one.
    /// Called only when the global cap is exceeded, so it runs infrequently.
    /// (グローバル上限超過時のみ呼ばれるため実行頻度は低い)
    fn prune(&mut self) {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();

        let worst = self
            .data
            .iter()
            .map(|(k, ts)| {
                let s: f64 = ts.iter().map(|&t| age_weight(now, t)).sum();
                (k.clone(), s)
            })
            .min_by(|(_, a), (_, b)| a.total_cmp(b))
            .map(|(k, _)| k);

        if let Some(key) = worst {
            self.data.remove(&key);
        }
    }
}

/// z-shell style aging: recent accesses are worth more than old ones.
/// Weights match the spec: ≤1h → 4.0, ≤1d → 2.0, ≤1w → 1.0, older → 0.25
fn age_weight(now: u64, timestamp: u64) -> f64 {
    let age_secs = now.saturating_sub(timestamp);
    if age_secs <= 3_600 {
        4.0
    } else if age_secs <= 86_400 {
        2.0
    } else if age_secs <= 604_800 {
        1.0
    } else {
        0.25
    }
}

fn frecency_path() -> PathBuf {
    PathBuf::from(env::var("HOME").unwrap_or_default())
        .join(".config")
        .join("HomeRun")
        .join("frecency.json")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn score_unknown_path_is_zero() {
        let store = FrecencyStore::default();
        assert_eq!(store.score("/nonexistent"), 0.0);
    }

    #[test]
    fn record_increases_score() {
        let mut store = FrecencyStore::default();
        store.record("/some/path");
        // A just-recorded access should have weight 4.0 (within 1 hour)
        assert!((store.score("/some/path") - 4.0).abs() < 1e-9);
    }

    #[test]
    fn per_path_cap_is_enforced() {
        let mut store = FrecencyStore::default();
        for _ in 0..MAX_TIMESTAMPS_PER_PATH + 10 {
            store.record("/capped");
        }
        assert!(store.data["/capped"].len() <= MAX_TIMESTAMPS_PER_PATH);
    }

    #[test]
    fn prune_keeps_total_paths_within_limit() {
        let mut store = FrecencyStore::default();
        for i in 0..=MAX_PATHS {
            store.record(&format!("/path/{i}"));
        }
        assert!(store.data.len() <= MAX_PATHS);
    }
}
