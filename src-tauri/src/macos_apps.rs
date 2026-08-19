use serde::Serialize;

#[derive(Serialize)]
pub struct AppInfo {
    pub name: String,
    pub path: String,
}

#[cfg(target_os = "macos")]
pub fn apps_for_path(file_path: &str) -> Result<Vec<AppInfo>, String> {
    use objc2_app_kit::NSWorkspace;
    use objc2_foundation::{NSString, NSURL};

    let workspace = NSWorkspace::sharedWorkspace();
    let ns_path = NSString::from_str(file_path);
    // file:// URL required; plain paths return empty array from Launch Services
    // (plainパスはLaunch Servicesに拒否されるためfile://URLに変換する)
    let file_url = NSURL::fileURLWithPath(&ns_path);
    let app_urls = workspace.URLsForApplicationsToOpenURL(&file_url);

    let mut apps = Vec::new();
    let count = app_urls.count();
    for i in 0..count {
        let url = app_urls.objectAtIndex(i);
        let path_str = match url.path() {
            Some(p) => p.to_string(),
            None => continue,
        };
        if path_str.is_empty() {
            continue;
        }

        // Derive display name from path stem as a reliable fallback for any bundle
        // (バンドル名取得の確実なフォールバックとしてパスの末尾から生成する)
        let name = std::path::Path::new(&path_str)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(&path_str)
            .to_string();

        apps.push(AppInfo {
            name,
            path: path_str,
        });
    }
    Ok(apps)
}

#[cfg(not(target_os = "macos"))]
pub fn apps_for_path(_: &str) -> Result<Vec<AppInfo>, String> {
    Err("macOS only".into())
}
