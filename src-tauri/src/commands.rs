use std::collections::HashMap;

use serde::Serialize;

use crate::fs_ops::{self, FileEntry};
use crate::macos_apps::AppInfo;

// ── Paste progress event ─────────────────────────────────────────────────────

#[derive(Clone, serde::Serialize)]
struct PasteProgress {
    src: String,
    bytes_done: u64,
    total_bytes: u64, // 0 = directory (indeterminate marker)
}

// ── File operation types ──────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct OperationKeybindingsDto {
    pub delete: String,
    pub copy: String,
    pub cut: String,
    pub paste: String,
    pub quick_look: String,
    pub rename: String,
    pub favorites: String,
    pub context_menu: String,
    pub new_folder: String,
    pub new_file: String,
    pub history: String,
    pub copy_path: String,
    pub grid_mode_toggle: String,
    pub fuzzy_finder: String,
    pub inline_search: String,
    pub open_in_terminal: String,
    pub actions: String,
    pub airdrop: String,
    pub toggle_select: String,
    pub settings: String,
}

// Both get_operation_keybindings and the guide need the same conversion, so it lives
// here instead of being spelled out at each call site
// (キーバインド操作とガイドの両方で同じ変換が要るため一箇所にまとめる)
impl From<crate::config::OperationKeybindings> for OperationKeybindingsDto {
    fn from(kb: crate::config::OperationKeybindings) -> Self {
        Self {
            delete: kb.delete,
            copy: kb.copy,
            cut: kb.cut,
            paste: kb.paste,
            quick_look: kb.quick_look,
            rename: kb.rename,
            favorites: kb.favorites,
            context_menu: kb.context_menu,
            new_folder: kb.new_folder,
            new_file: kb.new_file,
            history: kb.history,
            copy_path: kb.copy_path,
            grid_mode_toggle: kb.grid_mode_toggle,
            fuzzy_finder: kb.fuzzy_finder,
            inline_search: kb.inline_search,
            open_in_terminal: kb.open_in_terminal,
            actions: kb.actions,
            airdrop: kb.airdrop,
            toggle_select: kb.toggle_select,
            settings: kb.settings,
        }
    }
}

#[derive(Serialize)]
pub struct ActionItem {
    pub id: String,
    pub name: String,
    pub path: String,
}

#[tauri::command]
pub async fn list_dir(
    path: String,
    sort: Option<crate::config::SortOverride>,
    frecency: tauri::State<'_, std::sync::Mutex<crate::frecency::FrecencyStore>>,
) -> Result<Vec<FileEntry>, String> {
    // Reload config on every call so edits to config.toml take effect immediately
    // without restarting the app (アプリ再起動なしで設定変更を即反映するため毎回リロードする)
    let config = crate::config::load_or_init();
    let configured = config.sort_config_for(&path);
    let sort = sort.map_or(configured, |s| configured.with_override(s));
    let favorites: std::collections::HashSet<String> =
        config.favorites.directories.into_iter().collect();
    let folder_colors = config.folder_colors.clone();

    // Only clone the store when frecency sorting is active to avoid unnecessary heap
    // allocation on every directory listing (非frecencyソート時の不要なクローンを避ける)
    let store_snapshot = if sort.sort_by == crate::config::SortBy::Frecency {
        Some(frecency.lock().map_err(|e| e.to_string())?.clone())
    } else {
        None
    };

    // Offload blocking directory I/O so the async executor isn't stalled;
    // the Mutex guard must not be held across the await point, so we work with
    // a cloned snapshot instead (MutexガードをawaitをまたいでHoldしないようスナップショットを使う)
    tokio::task::spawn_blocking(move || {
        fs_ops::read_dir(
            &path,
            &sort,
            store_snapshot.as_ref(),
            &favorites,
            &folder_colors,
        )
    })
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
pub async fn get_open_with_apps(path: String) -> Result<Vec<AppInfo>, String> {
    // Launch Services query does file I/O internally — offload to blocking thread
    // (NSWorkspaceはファイルI/Oを行うためblockingスレッドで実行する)
    tokio::task::spawn_blocking(move || crate::macos_apps::apps_for_path(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn open_file_with_app(path: String, app_path: String) -> Result<(), String> {
    // `open -a` handles sandbox path bookmarks correctly without requiring UI thread
    // (open -aはサンドボックスパスブックマークを正しく扱い、UIスレッドも不要)
    tokio::task::spawn_blocking(move || {
        let out = std::process::Command::new("open")
            .args(["-a", &app_path, &path])
            .output()
            .map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(())
        } else {
            Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn pick_app_to_open_with() -> Result<Option<String>, String> {
    // osascript exits non-zero on user cancel — treat as None, not an error
    // (ユーザーキャンセル時はosascriptが非ゼロ終了するためNoneとして扱う)
    tokio::task::spawn_blocking(|| {
        let out = std::process::Command::new("osascript")
            .args(["-e", "POSIX path of (choose application as alias)"])
            .output()
            .map_err(|e| e.to_string())?;
        if out.status.success() {
            let p = String::from_utf8_lossy(&out.stdout).trim().to_string();
            Ok(if p.is_empty() { None } else { Some(p) })
        } else {
            Ok(None)
        }
    })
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
/// Offloaded to a blocking thread because NSImage I/O is synchronous.
/// `size` is the max long-edge in points; callers choose 300 for the narrow panel
/// and a larger value (e.g. 1600) for the expanded preview mode.
/// (NSImageのI/Oは同期なのでblocking threadに移す。sizeはプレビューサイズに応じて呼び出し側が指定する)
#[tauri::command]
pub async fn get_file_thumbnail(path: String, size: f64) -> Result<String, String> {
    tokio::task::spawn_blocking(move || crate::macos_preview::thumbnail_for_path(&path, size))
        .await
        .map_err(|e| e.to_string())?
}

// Reload config on every call so edits to config.toml take effect without restarting the app
// (アプリ再起動なしで設定変更を反映するため毎回リロードする)
#[tauri::command]
pub fn get_operation_keybindings() -> OperationKeybindingsDto {
    crate::config::load_or_init().operation_keybindings.into()
}

/// List all .sh scripts in ~/.config/HomeRun/actions/, sorted by name.
/// Offloaded to a blocking thread because read_dir does file I/O.
/// (read_dirはI/Oのためblocking threadで実行する)
#[tauri::command]
pub async fn list_actions() -> Result<Vec<ActionItem>, String> {
    tokio::task::spawn_blocking(|| {
        let dir = crate::actions::actions_dir();
        let mut items: Vec<ActionItem> = std::fs::read_dir(&dir)
            .map_err(|e| e.to_string())?
            .filter_map(|entry| entry.ok())
            .filter(|entry| {
                entry
                    .file_name()
                    .to_str()
                    .map(|n| n.ends_with(".sh"))
                    .unwrap_or(false)
            })
            .map(|entry| {
                let filename = entry.file_name().to_string_lossy().into_owned();
                let name = crate::actions::filename_to_display_name(&filename);
                let path = entry.path().to_string_lossy().into_owned();
                ActionItem {
                    id: filename,
                    name,
                    path,
                }
            })
            .collect();
        items.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(items)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Run a script with the target path as $1.
/// Returns stdout on success, or stderr as an Err so the frontend can show a toast.
/// (成功時はstdoutを返し、失敗時はstderrをErrとして返してフロントエンドがトーストを表示できるようにする)
#[tauri::command]
pub async fn run_action(action_path: String, target_path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let parent_dir = std::path::Path::new(&target_path)
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default();
        let out = std::process::Command::new("bash")
            .arg(&action_path)
            .arg(&target_path)
            .env("HOME_RUN_TARGET", &target_path)
            .env("HOME_RUN_DIR", &parent_dir)
            .output()
            .map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
        } else {
            Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

// Reload config so terminal app changes take effect without restart
// (アプリ再起動なしでターミナルアプリ変更を反映するため毎回設定を読み込む)
#[tauri::command]
pub async fn open_in_terminal(path: String) -> Result<(), String> {
    let app_name = crate::config::load_or_init().terminal.app;
    tokio::task::spawn_blocking(move || {
        // iTerm2 does not honour the path argument passed via `open -a`;
        // AppleScript is the only reliable way to open a new window at a specific directory.
        // `quoted form of` delegates shell-escaping to AppleScript so paths with spaces work correctly.
        // (iTerm2はopen -aのパス引数をカレントディレクトリとして解釈しないためAppleScriptを使う。
        //  quoted form ofでシェルエスケープをAppleScriptに委ねてスペース入りパスに対応する)
        let normalized = app_name.to_lowercase();
        if normalized == "iterm" || normalized == "iterm2" {
            // Escape any `"` in the path so it's safe inside the AppleScript string literal
            // (パス中の " をエスケープしてAppleScript文字列リテラル内で安全に使えるようにする)
            let escaped_path = path.replace('"', "\\\"");
            let script = format!(
                r#"tell application "iTerm"
    activate
    set newWindow to (create window with default profile)
    tell current session of newWindow
        write text "cd " & quoted form of "{escaped_path}"
    end tell
end tell"#
            );
            let out = std::process::Command::new("osascript")
                .args(["-e", &script])
                .output()
                .map_err(|e| e.to_string())?;
            if out.status.success() {
                Ok(())
            } else {
                Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
            }
        } else {
            let out = std::process::Command::new("open")
                .args(["-a", &app_name, &path])
                .output()
                .map_err(|e| e.to_string())?;
            if out.status.success() {
                Ok(())
            } else {
                Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

// NSSharingService.performWithItems: must run on the main thread — it creates a UI panel
// anchored to the app's event loop. osascript runs in a separate process with no window
// context, so the panel never appears. run_on_main_thread dispatches into the Tauri event loop.
// (performWithItems:はUIパネルを生成するためメインスレッドで呼ぶ必要がある。
//  osascriptは別プロセスでウィンドウコンテキストがないためパネルが表示されない)
#[tauri::command]
pub fn airdrop_share(path: String, app: tauri::AppHandle) -> Result<(), String> {
    app.run_on_main_thread(move || {
        #[cfg(target_os = "macos")]
        unsafe {
            use objc2::msg_send;
            use objc2_app_kit::NSSharingService;
            use objc2_foundation::{NSArray, NSString, NSURL};

            let ns_path = NSString::from_str(&path);
            let url = NSURL::fileURLWithPath(&ns_path);
            let service_name = NSString::from_str("com.apple.share.AirDrop.send");

            if let Some(service) = NSSharingService::sharingServiceNamed(&service_name) {
                // Pass NSArray<NSURL> via msg_send! — Objective-C type parameters are
                // erased at runtime so NSArray<NSURL> is accepted where NSArray<id> is expected
                // (型パラメータはランタイムで消えるためNSArray<NSURL>をそのまま渡せる)
                let url_arr = [url];
                let items = NSArray::from_retained_slice(&url_arr);
                let _: () = msg_send![&*service, performWithItems: &*items];
            }
        }
    })
    .map_err(|e| e.to_string())
}

// Commands may run off the main thread, where the Text Input Sources API aborts the process,
// so the call is dispatched explicitly. The channel carries the OS error back to the caller
// instead of losing it inside the closure
// (TIS APIはメインスレッド外で呼ぶとプロセスが落ちるため明示的にディスパッチする。
//  クロージャ内のエラーを握り潰さないようチャネルで呼び出し元へ返す)
#[tauri::command]
pub async fn select_ascii_input_source(app: tauri::AppHandle) -> Result<(), String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        tx.send(crate::macos_input_source::select_ascii_input_source())
            .ok();
    })
    .map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())?
}

// Use trash crate for safe deletion — sends to OS recycle bin instead of permanent removal
// (trash crateでOSのゴミ箱に移動し、恒久削除を避ける)
#[tauri::command]
pub async fn move_to_trash(paths: Vec<String>) -> Result<(), String> {
    // Each call starts an AppleScript, so items go together rather than one by one; chunks keep
    // the script within the OS limit on argument length
    // (呼び出しごとにAppleScriptが起動するため一括で渡す。引数長のOS上限を超えないよう分割する)
    tokio::task::spawn_blocking(move || {
        paths
            .chunks(200)
            .try_for_each(|chunk| trash::delete_all(chunk).map_err(|e| e.to_string()))
    })
    .await
    .map_err(|e| e.to_string())?
}

// Returns names (not full paths) of entries that would conflict in dest_dir
// (ペースト前の軽量チェック; spawn_blocking不要でパス存在確認のみ)
#[tauri::command]
pub async fn check_paste_conflicts(srcs: Vec<String>, dest_dir: String) -> Vec<String> {
    srcs.iter()
        .filter_map(|src| {
            let name = std::path::Path::new(src).file_name()?.to_str()?;
            if std::path::Path::new(&dest_dir).join(name).exists() {
                Some(name.to_string())
            } else {
                None
            }
        })
        .collect()
}

// Returns the destination path so the frontend can refresh the exact directory and
// select the newly-created copy (コピー先パスを返すことでフロントエンドが新しいファイルを選択できるようにする)
#[tauri::command]
pub async fn copy_file(
    src: String,
    dest_dir: String,
    conflict_mode: String,
    app: tauri::AppHandle,
) -> Result<String, String> {
    let app = app.clone();
    tokio::task::spawn_blocking(move || {
        use tauri::Emitter;
        let src_path = std::path::Path::new(&src);
        let file_name = src_path
            .file_name()
            .ok_or_else(|| "invalid source path".to_string())?;
        let mut dest = std::path::PathBuf::from(&dest_dir).join(file_name);

        if dest.exists() {
            match conflict_mode.as_str() {
                "overwrite" => {
                    // Guard against same-path copy: for files File::create truncates src before reading,
                    // for dirs remove_dir_all destroys src before copy_dir_recursive can read it
                    // (同一パスへのコピーはファイルは0B化、ディレクトリはsrc削除後にコピー不能になる)
                    let same = std::fs::canonicalize(src_path)
                        .and_then(|a| std::fs::canonicalize(&dest).map(|b| a == b))
                        .unwrap_or(false);
                    if same {
                        return dest
                            .to_str()
                            .map(|s| s.to_string())
                            .ok_or_else(|| "path encoding error".to_string());
                    }
                    if dest.is_dir() {
                        // copy_dir_recursive creates the dir itself, so remove the existing one first
                        // (copy_dir_recursiveが新規作成するため既存ディレクトリを先に削除する)
                        std::fs::remove_dir_all(&dest).map_err(|e| e.to_string())?;
                    }
                }
                _ => {
                    let stem = src_path.file_stem().and_then(|s| s.to_str()).unwrap_or("");
                    let ext = src_path.extension().and_then(|s| s.to_str()).unwrap_or("");
                    let mut n = 1u32;
                    loop {
                        let candidate = if ext.is_empty() {
                            format!("{stem}-{n}")
                        } else {
                            format!("{stem}-{n}.{ext}")
                        };
                        dest = std::path::PathBuf::from(&dest_dir).join(candidate);
                        if !dest.exists() {
                            break;
                        }
                        n += 1;
                    }
                }
            }
        }

        if src_path.is_dir() {
            // total_bytes=0 signals indeterminate (directory) to the frontend
            // (total_bytes=0でディレクトリの不確定プログレスをフロントエンドに伝える)
            app.emit(
                "paste-progress",
                PasteProgress {
                    src: src.clone(),
                    bytes_done: 0,
                    total_bytes: 0,
                },
            )
            .ok();
            copy_dir_recursive(src_path, &dest)?;
            app.emit(
                "paste-progress",
                PasteProgress {
                    src: src.clone(),
                    bytes_done: 1,
                    total_bytes: 1,
                },
            )
            .ok();
        } else {
            copy_file_with_progress(src_path, &dest, &src, &app)?;
        }

        dest.to_str()
            .map(|s| s.to_string())
            .ok_or_else(|| "path encoding error".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

// Try atomic rename first; fall back to copy+delete for cross-device moves (EXDEV)
// (同一ファイルシステムではrenameがアトミック、クロスデバイスの場合はコピー後に元を削除)
#[tauri::command]
pub async fn move_file(
    src: String,
    dest_dir: String,
    conflict_mode: String,
    app: tauri::AppHandle,
) -> Result<String, String> {
    let app = app.clone();
    tokio::task::spawn_blocking(move || {
        use tauri::Emitter;
        let src_path = std::path::Path::new(&src);
        let file_name = src_path
            .file_name()
            .ok_or_else(|| "invalid source path".to_string())?;
        let mut dest = std::path::PathBuf::from(&dest_dir).join(file_name);

        if dest.exists() {
            match conflict_mode.as_str() {
                "overwrite" => {
                    // Directory dest must be removed first since rename/copy creates it
                    // (renameやコピーが新規作成するため既存ディレクトリを先に削除する)
                    if dest.is_dir() {
                        std::fs::remove_dir_all(&dest).map_err(|e| e.to_string())?;
                    }
                }
                _ => {
                    let stem = src_path.file_stem().and_then(|s| s.to_str()).unwrap_or("");
                    let ext = src_path.extension().and_then(|s| s.to_str()).unwrap_or("");
                    let mut n = 1u32;
                    loop {
                        let candidate = if ext.is_empty() {
                            format!("{stem}-{n}")
                        } else {
                            format!("{stem}-{n}.{ext}")
                        };
                        dest = std::path::PathBuf::from(&dest_dir).join(candidate);
                        if !dest.exists() {
                            break;
                        }
                        n += 1;
                    }
                }
            }
        }

        // rename is preferred (atomic, instant on same volume); copy+delete handles cross-volume
        // (renameは同一ボリューム内でアトミック; クロスボリュームはコピー後に元を削除)
        if std::fs::rename(src_path, &dest).is_ok() {
            // Instant rename — emit 100% so the frontend progress bar completes
            // (rename成功時はフロントエンドのプログレスバーを即座に完了させる)
            app.emit(
                "paste-progress",
                PasteProgress {
                    src: src.clone(),
                    bytes_done: 1,
                    total_bytes: 1,
                },
            )
            .ok();
        } else if src_path.is_dir() {
            app.emit(
                "paste-progress",
                PasteProgress {
                    src: src.clone(),
                    bytes_done: 0,
                    total_bytes: 0,
                },
            )
            .ok();
            copy_dir_recursive(src_path, &dest)?;
            std::fs::remove_dir_all(src_path).map_err(|e| e.to_string())?;
            app.emit(
                "paste-progress",
                PasteProgress {
                    src: src.clone(),
                    bytes_done: 1,
                    total_bytes: 1,
                },
            )
            .ok();
        } else {
            copy_file_with_progress(src_path, &dest, &src, &app)?;
            std::fs::remove_file(src_path).map_err(|e| e.to_string())?;
        }

        dest.to_str()
            .map(|s| s.to_string())
            .ok_or_else(|| "path encoding error".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

// ── Favorites command ──────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct FavoriteItemDto {
    pub name: String,
    pub path: String,
    pub is_volume: bool,
    pub is_cloud: bool,
    pub color_label: String,
}

// Reload config on every call so edits to config.toml take effect without restarting the app
// (アプリ再起動なしで設定変更を反映するため毎回リロードする)
#[tauri::command]
pub fn get_favorites() -> Vec<FavoriteItemDto> {
    let config = crate::config::load_or_init();
    let home = std::env::var("HOME").unwrap_or_default();

    // Known cloud service names are handled by detect_cloud_service; all other entries are paths
    // (クラウドサービス名はdetect_cloud_serviceで処理するため、パスとして扱わない)
    const CLOUD_NAMES: &[&str] = &["iCloud Drive", "Google Drive", "OneDrive"];

    let folder_colors = &config.folder_colors;
    let mut items: Vec<FavoriteItemDto> = config
        .favorites
        .directories
        .iter()
        .filter(|d| !CLOUD_NAMES.contains(&d.as_str()))
        .map(|path| {
            let name = std::path::Path::new(path)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or(path)
                .to_string();
            let color_label = folder_colors.get(path).cloned().unwrap_or_default();
            FavoriteItemDto {
                name,
                path: path.clone(),
                is_volume: false,
                is_cloud: false,
                color_label,
            }
        })
        .collect();

    items.extend(list_removable_volumes());

    // Detect cloud services in config order — only entries that are both listed and connected appear
    // (設定に書かれたサービスのみを順番通りに接続確認し、接続済みのものだけ追加する)
    let cloud_items: Vec<FavoriteItemDto> = config
        .favorites
        .directories
        .iter()
        .filter_map(|name| detect_cloud_service(name, &home))
        .collect();
    items.extend(cloud_items);

    items
}

#[tauri::command]
pub async fn set_favorite(path: String, favorite: bool) -> Result<(), String> {
    tokio::task::spawn_blocking(move || crate::config_edit::set_favorite(&path, favorite))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_folder_color(path: String, color: Option<String>) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        crate::config_edit::set_folder_color(&path, color.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_jump_key(path: String, key: Option<String>, replace: bool) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        crate::config_edit::set_jump_key(&path, key.as_deref(), replace)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Scan /Volumes/ and return mounted external volumes.
/// Uses `diskutil list external physical` as an allowlist so that disk images (DMG mounts),
/// recovery partitions, and other non-physical volumes are excluded automatically.
/// Falls back to the symlink-only filter if diskutil is unavailable.
/// (diskutil の外部物理ディスク一覧をallowlistにすることで、
/// DMGマウントや回復パーティションをdiskutilに任せて除外する)
fn list_removable_volumes() -> Vec<FavoriteItemDto> {
    let external_mounts = external_disk_mount_points();

    let Ok(read_dir) = std::fs::read_dir("/Volumes") else {
        return vec![];
    };

    let mut volumes: Vec<FavoriteItemDto> = read_dir
        .filter_map(|entry| entry.ok())
        .filter(|entry| {
            // Symlinks point to the internal system volume — skip them
            // (シンボリックリンクは内蔵システムボリュームを指すためスキップする)
            entry
                .path()
                .symlink_metadata()
                .map(|m| !m.file_type().is_symlink())
                .unwrap_or(false)
        })
        .filter(|entry| {
            // Skip hidden volumes (e.g. .timemachine recovery partitions)
            // (隠しボリュームはTime Machine回復パーティションなどのため除外する)
            entry
                .file_name()
                .to_str()
                .map(|n| !n.starts_with('.'))
                .unwrap_or(false)
        })
        .filter(|entry| {
            // When diskutil succeeded, only include paths it reported as external physical disks.
            // Without this allowlist, disk images (e.g. /Volumes/dmg.XXXXXX) would also appear.
            // (diskutilが成功した場合のみallowlistを使用し、DMGマウントを除外する)
            match &external_mounts {
                Some(mounts) => mounts.contains(entry.path().to_string_lossy().as_ref()),
                None => true, // diskutil unavailable — fall back to symlink filter only
            }
        })
        .map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            let path = entry.path().to_string_lossy().into_owned();
            FavoriteItemDto {
                name,
                path,
                is_volume: true,
                is_cloud: false,
                color_label: String::new(),
            }
        })
        .collect();

    // Sort by name for stable ordering across mounts/unmounts
    // (マウント順序が変わっても表示順が安定するよう名前順にソートする)
    volumes.sort_by(|a, b| a.name.cmp(&b.name));
    volumes
}

/// Resolve a single cloud service name (as written in config `directories`) to a FavoriteItemDto.
/// Returns None when the service is not connected or the name is not a recognised cloud service.
/// Checking directory content guards against entries that remain on disk after disconnection.
/// (接続解除後もディレクトリが残るため、コンテンツ有無で接続済みか判断する)
fn detect_cloud_service(name: &str, home: &str) -> Option<FavoriteItemDto> {
    match name {
        "iCloud Drive" => {
            let path = format!("{home}/Library/Mobile Documents/com~apple~CloudDocs");
            if is_connected_cloud_dir(&path) {
                Some(FavoriteItemDto {
                    name: name.to_string(),
                    path,
                    is_volume: false,
                    is_cloud: true,
                    color_label: String::new(),
                })
            } else {
                None
            }
        }
        "Google Drive" => {
            // Google Drive lives in ~/Library/CloudStorage/GoogleDrive-<account>/
            // and places synced content under a locale-specific sub-directory
            // (Googleドライブはアカウント名付きのサブディレクトリ配下にロケール依存の名前で配置される)
            let cloud_dir = format!("{home}/Library/CloudStorage");
            let entry = std::fs::read_dir(&cloud_dir)
                .ok()?
                .filter_map(|e| e.ok())
                .find(|e| e.file_name().to_string_lossy().starts_with("GoogleDrive-"))?;
            let base = entry.path();
            // Use canonicalize() to obtain the true NFD filesystem path after is_dir() confirms
            // existence. macOS path lookup is NFD/NFC-transparent, so is_dir() succeeds with our
            // NFC source-code literal — but list_dir returns entry names in NFD. Without
            // canonicalize the parent-column findIndex comparison (NFC != NFD) always fails,
            // defaulting to index 0 and highlighting .Encrypted instead of マイドライブ.
            // (macOSパス解決はNFD/NFC透過だがlist_dirのentry.nameはNFDで返る。
            //  ソースコードのNFCリテラルをそのまま使うと親カラムのfindIndexが常に-1になる)
            let path = ["マイドライブ", "My Drive"]
                .iter()
                .filter_map(|sub| {
                    let candidate = base.join(sub);
                    if candidate.is_dir() {
                        candidate.canonicalize().ok()
                    } else {
                        None
                    }
                })
                .next()
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_else(|| base.to_string_lossy().into_owned());
            if is_connected_cloud_dir(&path) {
                Some(FavoriteItemDto {
                    name: name.to_string(),
                    path,
                    is_volume: false,
                    is_cloud: true,
                    color_label: String::new(),
                })
            } else {
                None
            }
        }
        "OneDrive" => {
            // OneDrive lives in ~/Library/CloudStorage/OneDrive-<tenant>/
            // (OneDriveはテナント名付きのサブディレクトリに配置される)
            let cloud_dir = format!("{home}/Library/CloudStorage");
            let entry = std::fs::read_dir(&cloud_dir)
                .ok()?
                .filter_map(|e| e.ok())
                .find(|e| e.file_name().to_string_lossy().starts_with("OneDrive-"))?;
            let path = entry.path().to_string_lossy().into_owned();
            if is_connected_cloud_dir(&path) {
                Some(FavoriteItemDto {
                    name: name.to_string(),
                    path,
                    is_volume: false,
                    is_cloud: true,
                    color_label: String::new(),
                })
            } else {
                None
            }
        }
        _ => None,
    }
}

/// Returns true when `path` exists as a directory AND contains at least one entry.
/// Checking for content guards against directories that remain after disconnection.
/// (コンテンツチェックで接続解除後に残る空ディレクトリを除外する)
fn is_connected_cloud_dir(path: &str) -> bool {
    std::fs::read_dir(path)
        .map(|mut d| d.next().is_some())
        .unwrap_or(false)
}

/// Run `diskutil list -plist external physical` and extract MountPoint values.
/// Returns None if diskutil fails (caller falls back to a looser filter).
/// "external physical" limits results to real hardware disks, excluding disk images and
/// virtual disks created by hdiutil.
/// (external physical フィルタで実ハードウェアのみに限定し、hdiutilの仮想ディスクを除外する)
fn external_disk_mount_points() -> Option<std::collections::HashSet<String>> {
    let output = std::process::Command::new("diskutil")
        .args(["list", "-plist", "external", "physical"])
        .output()
        .ok()?;

    if !output.status.success() {
        return None;
    }

    // Parse MountPoint values from the plist XML by looking for the key-value pair pattern.
    // A full plist parser is not needed: the `<key>MountPoint</key><string>…</string>` pattern
    // is stable across all diskutil plist output versions.
    // (正規のplistパーサ不要。キーと値のペアパターンのみ取得すれば十分)
    let text = String::from_utf8_lossy(&output.stdout);
    let mut mounts = std::collections::HashSet::new();
    let mut next_is_mount = false;

    for line in text.lines() {
        let line = line.trim();
        if line == "<key>MountPoint</key>" {
            next_is_mount = true;
        } else if next_is_mount {
            next_is_mount = false;
            if let Some(path) = line
                .strip_prefix("<string>")
                .and_then(|s| s.strip_suffix("</string>"))
            {
                if !path.is_empty() {
                    mounts.insert(path.to_string());
                }
            }
        }
    }

    Some(mounts)
}

// Delegate to diskutil which handles unmounting all partitions and sending the eject signal,
// matching macOS Finder's "Eject" behavior without requiring IOKit bindings.
// (IOKitバインディングなしでFinderのEjectと同等の動作をdiskutilに委譲する)
#[tauri::command]
pub async fn eject_volume(path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let output = std::process::Command::new("diskutil")
            .args(["eject", &path])
            .output()
            .map_err(|e| e.to_string())?;
        if output.status.success() {
            Ok(())
        } else {
            let msg = String::from_utf8_lossy(&output.stderr).trim().to_string();
            Err(msg)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

// ── Fuzzy finder commands ──────────────────────────────────────────────────────

/// Build (or refresh) the search index for the fuzzy finder.
/// WalkDir I/O runs in spawn_blocking without holding the Mutex to avoid stalling the executor.
/// The Mutex is only locked briefly to swap in the completed result.
/// (WalkDirのI/OはMutexを保持せずspawn_blocking内で実行してexecutorを詰まらせない)
#[tauri::command]
pub async fn build_search_index(
    index: tauri::State<'_, std::sync::Mutex<crate::search_index::SearchIndex>>,
) -> Result<usize, String> {
    let config = crate::config::load_or_init().fuzzy_finder;

    // Skip the expensive walk when the index is already valid for the current config
    // (設定が変わっていなければウォークをスキップしてすぐ返す)
    {
        let guard = index.lock().map_err(|e| e.to_string())?;
        if guard.is_fresh_for(&config) {
            return Ok(guard.entry_count());
        }
    }

    let cfg = config.clone();
    let entries = tokio::task::spawn_blocking(move || crate::search_index::collect_paths(&cfg))
        .await
        .map_err(|e| e.to_string())?;

    let count = entries.len();
    index
        .lock()
        .map_err(|e| e.to_string())?
        .store(entries, &config);
    Ok(count)
}

/// Score the index against `query` and return the top results.
/// nucleo scoring is CPU-bound but completes in a few ms for 100k entries,
/// so a synchronous command avoids the overhead of spawning a task.
/// (nucleo スコアリングは数ms以内に完了するため同期コマンドで十分)
#[tauri::command]
pub fn fuzzy_search(
    query: String,
    current_dir: String,
    index: tauri::State<'_, std::sync::Mutex<crate::search_index::SearchIndex>>,
) -> Result<Vec<crate::search_index::SearchResult>, String> {
    let config = crate::config::load_or_init();
    let max = config.fuzzy_finder.max_results;
    let mut results = index
        .lock()
        .map_err(|e| e.to_string())?
        .search(&query, max, &current_dir);
    // Enrich color_label from config after scoring since search_index has no config access
    // (search_indexはconfig非依存にするためスコアリング後にcolor_labelをenrichする)
    for r in &mut results {
        r.color_label = config
            .folder_colors
            .get(&r.path)
            .cloned()
            .unwrap_or_default();
    }
    Ok(results)
}

// Validate name then do an in-place rename using the parent directory as destination.
// Path separator injection ('/') and null bytes are rejected to prevent traversal attacks.
// (パス区切り文字やNULバイトを拒否してパストラバーサル攻撃を防ぐ)
#[tauri::command]
pub async fn rename_file(path: String, new_name: String) -> Result<(), String> {
    if new_name.contains('/') || new_name.contains('\0') || new_name.is_empty() {
        return Err("invalid name".to_string());
    }
    tokio::task::spawn_blocking(move || {
        let src = std::path::Path::new(&path);
        let parent = src.parent().ok_or_else(|| "no parent dir".to_string())?;
        let dest = parent.join(&new_name);
        // Refuse to rename if the destination already exists — std::fs::rename silently
        // overwrites on Unix, so we must guard explicitly before calling it.
        // (Unixのrename(2)は上書きするため、呼び出す前に存在チェックが必要)
        if dest.exists() {
            return Err(format!("\"{}\" already exists", new_name));
        }
        std::fs::rename(src, dest).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

// Validate name then create a directory; reuses the same traversal guards as rename_file
// (rename_fileと同じパストラバーサル防止バリデーションを流用する)
#[tauri::command]
pub async fn create_directory(parent_dir: String, name: String) -> Result<String, String> {
    if name.contains('/') || name.contains('\0') || name.is_empty() {
        return Err("invalid name".to_string());
    }
    tokio::task::spawn_blocking(move || {
        let dest = std::path::PathBuf::from(&parent_dir).join(&name);
        if dest.exists() {
            return Err(format!("\"{}\" already exists", name));
        }
        std::fs::create_dir(&dest).map_err(|e| e.to_string())?;
        dest.to_str()
            .map(|s| s.to_string())
            .ok_or_else(|| "path encoding error".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

// Validate name then create an empty file; same traversal guards as rename_file
// (rename_fileと同じパストラバーサル防止バリデーションを流用する)
#[tauri::command]
pub async fn create_file(parent_dir: String, name: String) -> Result<String, String> {
    if name.contains('/') || name.contains('\0') || name.is_empty() {
        return Err("invalid name".to_string());
    }
    tokio::task::spawn_blocking(move || {
        let dest = std::path::PathBuf::from(&parent_dir).join(&name);
        if dest.exists() {
            return Err(format!("\"{}\" already exists", name));
        }
        std::fs::File::create(&dest).map_err(|e| e.to_string())?;
        dest.to_str()
            .map(|s| s.to_string())
            .ok_or_else(|| "path encoding error".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

// ── Preview window commands ────────────────────────────────────────────────────

// ── Preview window commands ────────────────────────────────────────────────────

// Compute centered position explicitly rather than calling window.center() to avoid a race
// where macOS hasn't committed the new size yet when center() calculates the target coordinates.
// (set_sizeの確定前にcenter()が走る競合を避けるため、モニター座標から中央位置を直接計算する)
fn centered_position(
    mon_pos: tauri::PhysicalPosition<i32>,
    mon_size: tauri::PhysicalSize<u32>,
    win_w: u32,
    win_h: u32,
) -> tauri::PhysicalPosition<i32> {
    let x = mon_pos.x + (mon_size.width as i32 - win_w as i32) / 2;
    let y = mon_pos.y + (mon_size.height as i32 - win_h as i32) / 2;
    tauri::PhysicalPosition::new(x, y)
}

// Resize to 90% of the current monitor so the large preview has maximum room
// while still leaving a visible border that confirms the window isn't fullscreen
// (プレビューの表示領域を最大化しつつ、フルスクリーンではないことが分かる余白を残すため90%にする)
#[tauri::command]
pub async fn enter_preview_window(window: tauri::WebviewWindow) -> Result<(), String> {
    let monitor = window
        .current_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("no monitor")?;
    let mon_size = monitor.size();
    let mon_pos = monitor.position();
    let w = (mon_size.width as f64 * 0.90) as u32;
    let h = (mon_size.height as f64 * 0.90) as u32;
    let pos = centered_position(*mon_pos, *mon_size, w, h);
    window
        .set_size(tauri::Size::Physical(tauri::PhysicalSize::new(w, h)))
        .map_err(|e| e.to_string())?;
    window
        .set_position(tauri::Position::Physical(pos))
        .map_err(|e| e.to_string())?;
    Ok(())
}

// Restore the default 900×600 size used at startup so the window returns to its normal state
// (起動時と同じデフォルトサイズに戻す)
#[tauri::command]
pub async fn exit_preview_window(window: tauri::WebviewWindow) -> Result<(), String> {
    let monitor = window
        .current_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("no monitor")?;
    let mon_size = monitor.size();
    let mon_pos = monitor.position();
    let scale = monitor.scale_factor();
    // Convert logical 900×600 to physical pixels to compute the exact center offset
    // (論理サイズを物理ピクセルに変換して正確な中央オフセットを算出する)
    let phys_w = (900.0 * scale) as u32;
    let phys_h = (600.0 * scale) as u32;
    let pos = centered_position(*mon_pos, *mon_size, phys_w, phys_h);
    window
        .set_size(tauri::Size::Logical(tauri::LogicalSize::new(900.0, 600.0)))
        .map_err(|e| e.to_string())?;
    window
        .set_position(tauri::Position::Physical(pos))
        .map_err(|e| e.to_string())?;
    Ok(())
}

// Resize to 90% of the current monitor so the grid has maximum room for thumbnails
// while still leaving a visible border (グリッドのサムネイル表示領域を最大化しつつ余白を残すため90%にする)
#[tauri::command]
pub async fn enter_grid_window(window: tauri::WebviewWindow) -> Result<(), String> {
    let monitor = window
        .current_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("no monitor")?;
    let mon_size = monitor.size();
    let mon_pos = monitor.position();
    let w = (mon_size.width as f64 * 0.90) as u32;
    let h = (mon_size.height as f64 * 0.90) as u32;
    let pos = centered_position(*mon_pos, *mon_size, w, h);
    window
        .set_size(tauri::Size::Physical(tauri::PhysicalSize::new(w, h)))
        .map_err(|e| e.to_string())?;
    window
        .set_position(tauri::Position::Physical(pos))
        .map_err(|e| e.to_string())?;
    Ok(())
}

// Restore the default 900×600 size used at startup so the window returns to its normal state
// (起動時と同じデフォルトサイズに戻す)
#[tauri::command]
pub async fn exit_grid_window(window: tauri::WebviewWindow) -> Result<(), String> {
    let monitor = window
        .current_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("no monitor")?;
    let mon_size = monitor.size();
    let mon_pos = monitor.position();
    let scale = monitor.scale_factor();
    // Convert logical 900×600 to physical pixels to compute the exact center offset
    // (論理サイズを物理ピクセルに変換して正確な中央オフセットを算出する)
    let phys_w = (900.0 * scale) as u32;
    let phys_h = (600.0 * scale) as u32;
    let pos = centered_position(*mon_pos, *mon_size, phys_w, phys_h);
    window
        .set_size(tauri::Size::Logical(tauri::LogicalSize::new(900.0, 600.0)))
        .map_err(|e| e.to_string())?;
    window
        .set_position(tauri::Position::Physical(pos))
        .map_err(|e| e.to_string())?;
    Ok(())
}

// Cap at 100 KB to keep IPC payload small and avoid freezing the UI on huge files
// (IPC転送量を抑えてUIのフリーズを避けるため100KBで打ち切る)
#[tauri::command]
pub async fn read_text_file(path: String) -> Result<String, String> {
    const MAX_BYTES: u64 = 100_000;
    tokio::task::spawn_blocking(move || {
        use std::io::Read;
        let f = std::fs::File::open(&path).map_err(|e| e.to_string())?;
        let mut buf = Vec::new();
        f.take(MAX_BYTES)
            .read_to_end(&mut buf)
            .map_err(|e| e.to_string())?;
        let truncated = buf.len() as u64 == MAX_BYTES;

        // The frontend hands us every non-image file, so reject binaries here rather than
        // rendering a screen of U+FFFD. A NUL byte never appears in valid UTF-8 text.
        // (フロントは画像以外を全て投げてくるため、文字化け表示を避けてここでバイナリを弾く)
        if buf.contains(&0) {
            return Err("binary file".to_string());
        }

        match String::from_utf8(buf) {
            Ok(text) => Ok(text),
            Err(e) => {
                // A multi-byte codepoint sliced by the MAX_BYTES cut is expected; drop the
                // partial tail. Invalid bytes anywhere earlier mean this is not UTF-8 text.
                // (MAX_BYTESで切断された末尾の不完全な文字は許容し、それ以外は非テキストと判断する)
                let valid = e.utf8_error().valid_up_to();
                let bytes = e.into_bytes();
                if truncated && bytes.len() - valid < 4 {
                    Ok(String::from_utf8_lossy(&bytes[..valid]).into_owned())
                } else {
                    Err("binary file".to_string())
                }
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

// Chunked file copy with progress events; emits every ~512 KB to limit event volume
// (512KBごとにイベントを送ってイベント数を抑えながら進捗を通知する)
fn copy_file_with_progress(
    src: &std::path::Path,
    dest: &std::path::Path,
    src_key: &str,
    app: &tauri::AppHandle,
) -> Result<(), String> {
    use std::io::{Read, Write};
    use tauri::Emitter;

    let total_bytes = src.metadata().map(|m| m.len()).unwrap_or(0);
    app.emit(
        "paste-progress",
        PasteProgress {
            src: src_key.to_string(),
            bytes_done: 0,
            total_bytes,
        },
    )
    .ok();

    let mut reader = std::fs::File::open(src).map_err(|e| e.to_string())?;
    let mut writer = std::fs::File::create(dest).map_err(|e| e.to_string())?;
    let mut buf = [0u8; 65536];
    let mut bytes_done: u64 = 0;
    let mut last_reported: u64 = 0;
    const REPORT_INTERVAL: u64 = 524_288; // 512 KB

    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        writer.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        bytes_done += n as u64;
        if bytes_done - last_reported >= REPORT_INTERVAL {
            app.emit(
                "paste-progress",
                PasteProgress {
                    src: src_key.to_string(),
                    bytes_done,
                    total_bytes,
                },
            )
            .ok();
            last_reported = bytes_done;
        }
    }

    // Always emit 100% at the end regardless of throttle state
    // (スロットル状態に関わらず必ず100%を送信する)
    app.emit(
        "paste-progress",
        PasteProgress {
            src: src_key.to_string(),
            bytes_done: total_bytes,
            total_bytes,
        },
    )
    .ok();

    Ok(())
}

// Recursive directory copy needed because std::fs::copy only handles regular files
// (std::fs::copyはディレクトリを扱えないため再帰コピーを自前で実装する)
fn copy_dir_recursive(src: &std::path::Path, dest: &std::path::Path) -> Result<(), String> {
    std::fs::create_dir_all(dest).map_err(|e| e.to_string())?;
    for entry in std::fs::read_dir(src).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let ty = entry.file_type().map_err(|e| e.to_string())?;
        let dest_child = dest.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_recursive(&entry.path(), &dest_child)?;
        } else {
            std::fs::copy(entry.path(), &dest_child).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn set_watch_dir(
    path: String,
    watcher: tauri::State<'_, crate::fs_watcher::WatcherState>,
    app: tauri::AppHandle,
) -> Result<(), String> {
    use notify_debouncer_mini::new_debouncer;
    use notify_debouncer_mini::notify::RecursiveMode;
    use std::time::Duration;

    use tauri::Emitter;

    // Clone path into the closure so the frontend can validate the event
    // matches the currently-viewed directory, discarding stale events from old watchers.
    // (フロントエンドが古いwatcherからの古いイベントを除外できるようpathをpayloadに含める)
    let path_for_emit = path.clone();
    let app_handle = app.clone();

    // 300 ms debounce absorbs bursts from batch copies and editor write-then-rename patterns.
    // (300msでバッチコピーやエディタの書き込み→リネームによる連続イベントを吸収する)
    let mut debouncer = new_debouncer(
        Duration::from_millis(300),
        move |result: notify_debouncer_mini::DebounceEventResult| {
            if result.is_ok() {
                app_handle.emit("dir-changed", &path_for_emit).ok();
            }
            // Silently ignore watcher errors — they are transient (volume unmounted,
            // permission revoked) and must not surface as UI errors.
            // (ウォッチャーエラーはUIに出さない。一時的なものなのでサイレントに無視する)
        },
    )
    .map_err(|e| e.to_string())?;

    // NonRecursive: only watch the flat directory listing currently shown.
    // Recursive would fire for every descendant change, producing unnecessary noise.
    // (表示中のフラットなリストのみ監視する。再帰的だと不要なノイズが増える)
    debouncer
        .watcher()
        .watch(std::path::Path::new(&path), RecursiveMode::NonRecursive)
        .map_err(|e| e.to_string())?;

    // Replace the previous watcher — dropping the old Debouncer releases its OS handle.
    // The Mutex is held only for the swap, not across any I/O.
    // (古いDebouncer dropでOSハンドルが解放される。MutexはswapのみでI/O中は保持しない)
    *watcher.0.lock().map_err(|e| e.to_string())? = Some(debouncer);

    Ok(())
}

/// Open the user's config.toml in the system text editor.
/// `open -t` is used instead of a plain `open` because .toml has no default handler on a
/// clean macOS install, and where one exists it is usually an IDE rather than a quick editor.
/// (.tomlは既定の関連付けが無いか重量級のIDEに割り当てられていることが多いため、-tでテキストエディタを指定する)
#[tauri::command]
pub async fn open_settings() -> Result<(), String> {
    // load_or_init regenerates the file if the user deleted it, so the editor is never
    // handed a path that does not exist (削除済みでも再生成されるため存在しないパスを渡さずに済む)
    crate::config::load_or_init();
    let path = crate::config::user_config_path();

    tokio::task::spawn_blocking(move || {
        let out = std::process::Command::new("open")
            .arg("-t")
            .arg(&path)
            .output()
            .map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(())
        } else {
            Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

// ── Onboarding ────────────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct OnboardingDto {
    pub show: bool,
    pub global_shortcut: String,
    // The guide doubles as the keyboard reference, so it carries the whole binding set
    // rather than a starter subset (ガイドはキーボードリファレンスも兼ねるため全キーを渡す)
    pub keys: OperationKeybindingsDto,
    pub jumps: HashMap<String, String>,
}

/// Marker file that records the first-run guide having been dismissed.
/// Kept next to config.toml rather than in WebView localStorage because an app
/// update can reset the WebView data store and resurrect the guide
/// (アップデートでWebViewのデータが消えても再表示されないようconfig.tomlの隣にマーカーを置く)
fn onboarding_marker_path() -> std::path::PathBuf {
    crate::config::user_config_path().with_file_name(".onboarding-seen")
}

/// Report whether the first-run guide should be shown, together with the keys it
/// needs to display. The shortcut strings come from the live config so the guide
/// never teaches a binding the user has remapped
/// (ユーザーが変更したキーバインドと食い違わないよう、表示するキーは設定から読む)
#[tauri::command]
pub fn get_onboarding() -> OnboardingDto {
    let cfg = crate::config::load_or_init();
    OnboardingDto {
        show: !onboarding_marker_path().exists(),
        global_shortcut: cfg.global_shortcut.toggle,
        keys: cfg.operation_keybindings.into(),
        jumps: cfg.jump_targets,
    }
}

/// Persist the dismissal. Failures are swallowed by the caller: at worst the
/// guide appears once more, which is far better than blocking startup
/// (書き込み失敗時はもう一度表示されるだけで済むよう、呼び出し側でエラーを握り潰す)
#[tauri::command]
pub fn mark_onboarding_seen() -> Result<(), String> {
    let path = onboarding_marker_path();
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, b"").map_err(|e| e.to_string())
}
