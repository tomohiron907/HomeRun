use std::path::PathBuf;

// Embed default scripts at compile time so the binary is self-contained.
// The tuple is (filename, script_content).
// (デフォルトスクリプトをコンパイル時に埋め込み、バイナリを自己完結させる)
const DEFAULT_ACTIONS: &[(&str, &str)] = &[
    (
        "copy_path_to_clipboard.sh",
        include_str!("../../actions/copy_path_to_clipboard.sh"),
    ),
    (
        "reveal_in_finder.sh",
        include_str!("../../actions/reveal_in_finder.sh"),
    ),
    (
        "convert_heic_to_png.sh",
        include_str!("../../actions/convert_heic_to_png.sh"),
    ),
    (
        "make_executable.sh",
        include_str!("../../actions/make_executable.sh"),
    ),
    (
        "open_with_vscode.sh",
        include_str!("../../actions/open_with_vscode.sh"),
    ),
    (
        "compress_to_zip.sh",
        include_str!("../../actions/compress_to_zip.sh"),
    ),
];

pub fn actions_dir() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_default();
    PathBuf::from(home)
        .join(".config")
        .join("HomeRun")
        .join("actions")
}

/// Write default scripts to ~/.config/HomeRun/actions/ on first launch.
/// Existing files are never overwritten so user edits are preserved.
/// (既存ファイルは上書きしないためユーザー編集は保持される)
pub fn ensure_default_actions() {
    let dir = actions_dir();
    if std::fs::create_dir_all(&dir).is_err() {
        return;
    }

    for (filename, content) in DEFAULT_ACTIONS {
        let path = dir.join(filename);
        // Skip files that already exist — never clobber user edits
        // (ユーザー編集を保護するため既存ファイルはスキップする)
        if path.exists() {
            continue;
        }
        if std::fs::write(&path, content).is_ok() {
            // Set executable bit so scripts can be run directly without `bash` prefix
            // (bashプレフィックスなしに直接実行できるよう実行ビットを設定する)
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let perms = std::fs::Permissions::from_mode(0o755);
                let _ = std::fs::set_permissions(&path, perms);
            }
        }
    }
}

/// Convert a script filename to a human-readable display name.
/// Strips the `.sh` extension, splits on `_`, and title-cases each word.
/// Example: "copy_path_to_clipboard.sh" → "Copy Path To Clipboard"
/// (ファイル名を.sh除去・アンダースコア分割・タイトルケース変換で表示名にする)
pub fn filename_to_display_name(filename: &str) -> String {
    let base = filename.strip_suffix(".sh").unwrap_or(filename);
    base.split('_')
        .map(|word| {
            let mut chars = word.chars();
            match chars.next() {
                None => String::new(),
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}
