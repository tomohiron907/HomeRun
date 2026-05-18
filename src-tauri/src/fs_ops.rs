use std::cmp::Ordering;
use std::path::Path;
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use walkdir::WalkDir;

use crate::config::{SortBy, SortConfig, SortOrder};

#[derive(Debug, Serialize, Deserialize)]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: u64, // Unix timestamp in seconds
    pub created: u64,  // Unix timestamp in seconds; 0 on platforms that don't expose ctime (Linux ext4 など一部プラットフォームはctime非対応のため0にフォールバック)
    pub extension: String,
    pub is_favorite: bool,
    pub color_label: String, // empty = default folder color (空文字列 = デフォルト色)
}

/// Read exactly one level of a directory and sort the result according to `sort`.
/// `frecency` is only needed when `sort.sort_by == SortBy::Frecency`; pass `None` otherwise
/// to avoid cloning the store for every non-frecency listing (frecency不使用時のクローンを避けるためOptionで受け取る)
pub fn read_dir(
    path: &str,
    sort: &SortConfig,
    frecency: Option<&crate::frecency::FrecencyStore>,
    favorites: &std::collections::HashSet<String>,
    folder_colors: &std::collections::HashMap<String, String>,
) -> Result<Vec<FileEntry>, String> {
    let mut entries: Vec<FileEntry> = WalkDir::new(path)
        .min_depth(1)
        // max_depth(1) keeps this a flat listing; callers navigate into subdirs explicitly
        .max_depth(1)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter_map(|e| entry_from_walkdir(e).ok())
        .collect();

    for entry in &mut entries {
        entry.is_favorite = favorites.contains(&entry.path);
        entry.color_label = folder_colors.get(&entry.path).cloned().unwrap_or_default();
    }

    sort_entries(&mut entries, sort, frecency);
    Ok(entries)
}

fn entry_from_walkdir(entry: walkdir::DirEntry) -> Result<FileEntry, String> {
    let metadata = entry.metadata().map_err(|e| e.to_string())?;
    let path = entry.path().to_string_lossy().into_owned();
    let name = entry.file_name().to_string_lossy().into_owned();
    let is_dir = metadata.is_dir();

    // Directories report 0 bytes; their "size" is not meaningful at this level
    let size = if is_dir { 0 } else { metadata.len() };

    let modified = metadata
        .modified()
        .map(|t| t.duration_since(UNIX_EPOCH).unwrap_or_default().as_secs())
        .unwrap_or(0);

    // created() is not available on Linux ext4 and some other filesystems,
    // so we fall back to 0 rather than failing the whole listing
    let created = metadata
        .created()
        .map(|t| t.duration_since(UNIX_EPOCH).unwrap_or_default().as_secs())
        .unwrap_or(0);

    let extension = if is_dir {
        String::new()
    } else {
        Path::new(&name)
            .extension()
            .map(|e| e.to_string_lossy().into_owned())
            .unwrap_or_default()
    };

    Ok(FileEntry {
        name,
        path,
        is_dir,
        size,
        modified,
        created,
        extension,
        is_favorite: false, // marked by read_dir after the favorites set is available
        color_label: String::new(), // enriched by read_dir after folder_colors map is available
    })
}

/// Sort `entries` in-place according to `sort`. Extracted as a separate function
/// so it can be unit-tested independently of the filesystem (テスト容易性のためソートロジックを独立した関数に切り出す)
fn sort_entries(
    entries: &mut Vec<FileEntry>,
    sort: &SortConfig,
    frecency: Option<&crate::frecency::FrecencyStore>,
) {
    entries.sort_by(|a, b| {
        // Favorites always float to the top regardless of other sort criteria
        // (お気に入りは他の並び順に関わらず常に先頭にピン留めする)
        let fav_cmp = b.is_favorite.cmp(&a.is_favorite);

        // dirs_first is evaluated first so it always groups directories regardless
        // of the secondary sort field (ディレクトリ優先はセカンダリフィールドより常に優先する)
        let dir_cmp = if sort.dirs_first {
            b.is_dir.cmp(&a.is_dir)
        } else {
            Ordering::Equal
        };

        fav_cmp.then_with(|| dir_cmp).then_with(|| {
            // Frecency has a fixed ordering that must not be inverted by sort_order:
            // high score first, then A→Z for ties so unvisited files group predictably
            // (frecencyはスコア降順→名前昇順が唯一の有用な並び順なのでsort_orderを適用しない)
            if sort.sort_by == SortBy::Frecency {
                let sa = frecency.map_or(0.0, |s| s.score(&a.path));
                let sb = frecency.map_or(0.0, |s| s.score(&b.path));
                return sb.total_cmp(&sa).then_with(|| a.name.cmp(&b.name));
            }

            let field_cmp = match sort.sort_by {
                SortBy::Name => a.name.cmp(&b.name),
                SortBy::Modified => a.modified.cmp(&b.modified),
                SortBy::Size => a.size.cmp(&b.size),
                SortBy::Created => a.created.cmp(&b.created),
                SortBy::Frecency => unreachable!("handled above"),
            };
            match sort.sort_order {
                SortOrder::Asc => field_cmp,
                SortOrder::Desc => field_cmp.reverse(),
            }
        })
    });
}
