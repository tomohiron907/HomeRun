use std::collections::HashMap;

use crate::fs_ops::{self, FileEntry};

#[tauri::command]
pub async fn list_dir(
    path: String,
    frecency: tauri::State<'_, std::sync::Mutex<crate::frecency::FrecencyStore>>,
) -> Result<Vec<FileEntry>, String> {
    // Reload config on every call so edits to config.toml take effect immediately
    // without restarting the app (アプリ再起動なしで設定変更を即反映するため毎回リロードする)
    let sort = crate::config::load_or_init().sort_config_for(&path);

    // Only clone the store when frecency sorting is active to avoid unnecessary heap
    // allocation on every directory listing (非frecencyソート時の不要なクローンを避ける)
    let store_snapshot = if sort.sort_by == crate::config::SortBy::Frecency {
        Some(
            frecency
                .lock()
                .map_err(|e| e.to_string())?
                .clone(),
        )
    } else {
        None
    };

    // Offload blocking directory I/O so the async executor isn't stalled;
    // the Mutex guard must not be held across the await point, so we work with
    // a cloned snapshot instead (MutexガードをawaitをまたいでHoldしないようスナップショットを使う)
    tokio::task::spawn_blocking(move || fs_ops::read_dir(&path, &sort, store_snapshot.as_ref()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn record_access(
    path: String,
    frecency: tauri::State<'_, std::sync::Mutex<crate::frecency::FrecencyStore>>,
) -> Result<(), String> {
    let mut store = frecency.lock().map_err(|e| e.to_string())?;
    store.record(&path);
    store.save();
    Ok(())
}

#[tauri::command]
pub async fn open_file(path: String) -> Result<(), String> {
    // `open::that` spawns the OS default handler and returns immediately,
    // but we block a thread to avoid mixing sync I/O with async context
    tokio::task::spawn_blocking(move || open::that(&path).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn get_jump_targets() -> HashMap<String, String> {
    // Reload config on every call so edits to config.toml take effect without restarting
    // (アプリ再起動なしで設定変更を反映するため毎回リロードする)
    crate::config::load_or_init().jump_targets
}

#[tauri::command]
pub fn get_home_dir() -> Result<String, String> {
    // HOME on Unix, USERPROFILE on Windows — covers both platforms without extra crates
    std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn hide_window(window: tauri::WebviewWindow) -> Result<(), String> {
    window.hide().map_err(|e| e.to_string())
}

/// Offload NSWorkspace icon lookup to a blocking thread to avoid stalling the async executor.
/// Callers should cache by extension key so the same IPC is not repeated for the same file type.
#[tauri::command]
pub async fn get_file_icon(path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || crate::macos_icon::icon_for_path(&path))
        .await
        .map_err(|e| e.to_string())?
}

/// Generate a small (16×16) OS icon for the given path and write it to a temp PNG.
/// Returns the absolute path to the file, suitable for the drag plugin's `icon` parameter.
/// 16px matches the Finder drag preview size so it doesn't look oversized inside the window.
/// (16×16のOSアイコンを一時PNGに保存し、ドラッグプラグインのiconパラメータとして使えるパスを返す)
#[tauri::command]
pub async fn get_drag_icon_path(path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || crate::macos_icon::drag_icon_for_path(&path))
        .await
        .map_err(|e| e.to_string())?
}

/// Render a thumbnail for image/PDF files via NSImage and return a data URL.
/// Offloaded to a blocking thread because NSImage I/O is synchronous
/// (NSImageのI/Oは同期なのでasync executorをブロックしないようblocking threadに移す)
#[tauri::command]
pub async fn get_file_thumbnail(path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || crate::macos_preview::thumbnail_for_path(&path, 300.0))
        .await
        .map_err(|e| e.to_string())?
}
