use std::path::Path;
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use walkdir::WalkDir;

#[derive(Debug, Serialize, Deserialize)]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: u64, // Unix timestamp in seconds
    pub extension: String,
}

/// Read exactly one level of a directory, sorted: dirs first, then files, both alphabetically.
pub fn read_dir(path: &str) -> Result<Vec<FileEntry>, String> {
    let mut entries: Vec<FileEntry> = WalkDir::new(path)
        .min_depth(1)
        // max_depth(1) keeps this a flat listing; callers navigate into subdirs explicitly
        .max_depth(1)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter_map(|e| entry_from_walkdir(e).ok())
        .collect();

    entries.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then(a.name.cmp(&b.name)));
    Ok(entries)
}

/// Recursively walk `root` and return entries whose names contain `query` (case-insensitive).
pub fn search(root: &str, query: &str) -> Result<Vec<FileEntry>, String> {
    let query_lower = query.to_lowercase();

    let entries = WalkDir::new(root)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| {
            e.file_name()
                .to_string_lossy()
                .to_lowercase()
                .contains(&query_lower)
        })
        .filter_map(|e| entry_from_walkdir(e).ok())
        .collect();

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
        extension,
    })
}
