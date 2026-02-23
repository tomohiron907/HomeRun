mod commands;
mod fs_ops;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let window = app.get_webview_window("main").unwrap();

            #[cfg(target_os = "macos")]
            {
                // Make webview background fully transparent so vibrancy shows through (WebView背景を完全透明にしてVibrancy効果を透過させる)
                use tauri::window::Color;
                window.set_background_color(Some(Color(0, 0, 0, 0)))?;

                // Apply macOS native vibrancy effect (macOSネイティブVibrancy効果を適用)
                use tauri::window::{Effect, EffectState, EffectsBuilder};
                let effects = EffectsBuilder::new()
                    .effect(Effect::UnderWindowBackground)
                    .state(EffectState::FollowsWindowActiveState)
                    .build();
                window.set_effects(effects)?;
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_dir,
            commands::open_file,
            commands::search_files,
            commands::get_home_dir,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
