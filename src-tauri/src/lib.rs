mod actions;
mod commands;
mod config;
mod frecency;
mod fs_ops;
mod fs_watcher;
mod license;
mod macos_apps;
mod macos_icon;
mod macos_input_source;
mod macos_preview;
mod search_index;

use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_drag::init())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            // Accessory policy hides the Dock icon and menu bar presence,
            // matching the Raycast-style launcher pattern (AccessoryポリシーでDockアイコンを非表示にしてRaycast風ランチャーUIにする)
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            // Create ~/.config/HomeRun/config.toml on first launch if it doesn't exist
            // (初回起動時にデフォルト設定ファイルを生成する)
            let app_config = config::load_or_init();

            // Write default action scripts to ~/.config/HomeRun/actions/ on first launch
            // (初回起動時にデフォルトアクションスクリプトをアクションディレクトリに書き出す)
            actions::ensure_default_actions();

            // Load frecency history and register it as shared state so commands can access
            // it without re-reading the file on every call (アクセス履歴をStateとして登録し毎回ファイルを読まずに済むようにする)
            let frecency_store = crate::frecency::FrecencyStore::load();
            app.manage(std::sync::Mutex::new(frecency_store));

            // Register an empty search index; the frontend populates it on first open
            // (空のインデックスを登録しておき、フロントエンドが初回オープン時に構築する)
            app.manage(std::sync::Mutex::new(
                crate::search_index::SearchIndex::new(),
            ));

            // Register an empty watcher slot; set_watch_dir replaces it on each navigation.
            // (空スロットを登録しておき、ナビゲーションのたびにset_watch_dirが差し替える)
            app.manage(crate::fs_watcher::WatcherState::new());

            let window = app.get_webview_window("main").unwrap();

            #[cfg(target_os = "macos")]
            {
                // The UI has no light palette, so pin the window to dark. Otherwise the
                // UnderWindowBackground vibrancy follows the system appearance and paints
                // a near-white backdrop behind near-white text under macOS light mode.
                // (UIにライトパレットが無いため、ウィンドウを常にダーク外観に固定する)
                window.set_theme(Some(tauri::Theme::Dark))?;

                // Make webview background fully transparent so vibrancy shows through (WebView背景を完全透明にしてVibrancy効果を透過させる)
                use tauri::window::Color;
                window.set_background_color(Some(Color(0, 0, 0, 0)))?;

                // Apply macOS native vibrancy effect (macOSネイティブVibrancy効果を適用)
                use tauri::window::{Effect, EffectState, EffectsBuilder};
                let effects = EffectsBuilder::new()
                    .effect(Effect::UnderWindowBackground)
                    .state(EffectState::FollowsWindowActiveState)
                    // Must match the CSS border-radius so the native NSVisualEffectView
                    // and the WebView content are clipped to the same curve
                    // (NSVisualEffectViewとWebViewの角丸を一致させるためCSS側と同じ値を設定する)
                    .radius(12.0)
                    .build();
                window.set_effects(effects)?;
            }

            // Register the configured system-wide hotkey to toggle visibility,
            // centering the window on each show so it always appears at screen center
            // (設定されたグローバルホットキーを登録し、表示のたびに画面中央に配置する)
            use std::str::FromStr;
            use tauri_plugin_global_shortcut::{
                Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState,
            };
            // An unparsable string must not leave the app unreachable, so fall back to
            // Command+Space rather than skipping registration
            // (解析できない文字列でアプリが起動不能にならないようCommand+Spaceにフォールバックする)
            let configured = &app_config.global_shortcut.toggle;
            let shortcut = Shortcut::from_str(configured).unwrap_or_else(|e| {
                eprintln!(
                    "[HomeRun] invalid global_shortcut.toggle '{configured}' ({e}), using cmd+space"
                );
                Shortcut::new(Some(Modifiers::SUPER), Code::Space)
            });
            let win_toggle = window.clone();
            let registration = app.handle().global_shortcut().on_shortcut(
                shortcut,
                move |_app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        if win_toggle.is_visible().unwrap_or(false) {
                            win_toggle.hide().ok();
                        } else {
                            win_toggle.center().ok();
                            win_toggle.show().ok();
                            win_toggle.set_focus().ok();
                            win_toggle.emit("window-shown", ()).ok();
                        }
                    }
                },
            );
            // A hotkey already claimed by another app (Spotlight, Raycast, …) must not
            // abort startup — the tray menu still provides access
            // (他アプリが占有中のホットキーでも起動を中断しない。トレイメニューから操作できる)
            if let Err(e) = registration {
                eprintln!("[HomeRun] failed to register global shortcut '{configured}': {e}");
            }

            // Hide when focus is lost — skipped in dev builds so opening devtools
            // doesn't close the window (フォーカスを失ったら非表示にする — 開発ビルドではdevtoolsでウィンドウが閉じないよう無効化)
            #[cfg(not(debug_assertions))]
            {
                let win_focus = window.clone();
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::Focused(false) = event {
                        win_focus.hide().ok();
                    }
                });
            }

            // The app has no Dock icon and the window starts hidden, so without this a launch
            // looks like nothing happened and the user cannot tell whether it is running.
            // Focus is taken explicitly so the blur handler above does not hide it right back
            // (Dockアイコンがなく初期状態が非表示のため、起動時に一度出さないと起動したことが分からない。
            //  上のフォーカス喪失ハンドラに即座に消されないよう明示的にフォーカスを取る)
            window.center()?;
            window.show()?;
            window.set_focus()?;

            // Use "Template" naming convention so macOS auto-inverts the icon for dark/light mode
            // (TemplateサフィックスによりmacOSがダーク/ライトモードで自動的に色を反転する)
            // A menu-bar app has no About window and no Dock icon, so the tray menu is where
            // users look for the version. A disabled item shows it without an extra click
            // (Aboutウィンドウを持たないメニューバーアプリでは、トレイメニューがバージョンの
            //  確認場所になる。無効項目として置き、余計なクリックを挟まず読めるようにする)
            let version_item = MenuItem::with_id(
                app,
                "version",
                format!("HomeRun {}", app.package_info().version),
                false,
                None::<&str>,
            )?;
            let settings_item =
                MenuItem::with_id(app, "settings", "Settings…", true, None::<&str>)?;
            let guide_item =
                MenuItem::with_id(app, "guide", "Keyboard Guide…", true, None::<&str>)?;
            let license_item = MenuItem::with_id(app, "license", "License…", true, None::<&str>)?;
            let update_item = MenuItem::with_id(
                app,
                "check-updates",
                "Check for Updates…",
                true,
                None::<&str>,
            )?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit HomeRun", true, None::<&str>)?;
            let separator = PredefinedMenuItem::separator(app)?;
            let version_separator = PredefinedMenuItem::separator(app)?;
            let menu = Menu::with_items(
                app,
                &[
                    &version_item,
                    &version_separator,
                    &settings_item,
                    &guide_item,
                    &license_item,
                    &update_item,
                    &separator,
                    &quit_item,
                ],
            )?;

            // Decode grayscale template PNG to RGBA at startup because include_image! requires
            // RGBA format and macOS template icons are typically grayscale
            // (グレースケールのテンプレートPNGはRGBAでないためinclude_image!が使えず実行時に変換する)
            let icon_bytes = include_bytes!("../icons/tray-iconTemplate.png");
            let img = image::load_from_memory(icon_bytes)
                .expect("tray icon PNG is invalid")
                .into_rgba8();
            let (w, h) = (img.width(), img.height());
            let icon = tauri::image::Image::new_owned(img.into_raw(), w, h);

            TrayIconBuilder::new()
                .icon(icon)
                // icon_as_template enables macOS native template image rendering,
                // automatically adapting to the system appearance
                // (icon_as_templateでmacOSのテンプレート画像としてレンダリングしシステム外観に自動適応する)
                .icon_as_template(true)
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(|app, event| {
                    if event.id == "quit" {
                        app.exit(0);
                    } else if event.id == "settings" {
                        // The menu event handler is sync but open_settings does blocking I/O,
                        // so it is dispatched onto the async runtime instead of blocking the UI thread
                        // (メニューイベントは同期だがopen_settingsはブロッキングI/Oのため非同期ランタイムに逃がす)
                        tauri::async_runtime::spawn(async {
                            if let Err(e) = commands::open_settings().await {
                                eprintln!("[HomeRun] failed to open settings: {e}");
                            }
                        });
                    } else if event.id == "guide" {
                        // Same reason as "license" below: the guide is drawn inside the window,
                        // which is hidden on blur in release builds
                        // (下のlicenseと同理由。ガイドはウィンドウ内に描画されるため先に表示する)
                        if let Some(win) = app.get_webview_window("main") {
                            win.center().ok();
                            win.show().ok();
                            win.set_focus().ok();
                            win.emit("show-onboarding", ()).ok();
                        }
                    } else if event.id == "license" {
                        // The window is hidden on blur in release builds, so it has to be
                        // brought back before the panel can be seen
                        // (リリースビルドではフォーカス喪失で非表示になるため、先にウィンドウを出す)
                        if let Some(win) = app.get_webview_window("main") {
                            win.center().ok();
                            win.show().ok();
                            win.set_focus().ok();
                            win.emit("show-license-panel", ()).ok();
                        }
                    } else if event.id == "check-updates" {
                        // Same reason as "license": a manual check reports its result in the
                        // window, which is hidden on blur in release builds
                        // (licenseと同理由。手動チェックの結果はウィンドウ内に出るため先に表示する)
                        if let Some(win) = app.get_webview_window("main") {
                            win.center().ok();
                            win.show().ok();
                            win.set_focus().ok();
                            win.emit("check-for-updates", ()).ok();
                        }
                    }
                })
                .build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_dir,
            commands::open_file,
            commands::get_home_dir,
            commands::hide_window,
            commands::get_file_icon,
            commands::get_drag_icon_path,
            commands::record_access,
            commands::get_jump_targets,
            commands::get_file_thumbnail,
            commands::get_operation_keybindings,
            commands::move_to_trash,
            commands::check_paste_conflicts,
            commands::copy_file,
            commands::move_file,
            commands::build_search_index,
            commands::fuzzy_search,
            commands::select_ascii_input_source,
            commands::get_favorites,
            commands::eject_volume,
            commands::rename_file,
            commands::create_directory,
            commands::create_file,
            commands::get_open_with_apps,
            commands::open_file_with_app,
            commands::pick_app_to_open_with,
            commands::enter_preview_window,
            commands::exit_preview_window,
            commands::enter_grid_window,
            commands::exit_grid_window,
            commands::read_text_file,
            commands::open_in_terminal,
            commands::open_settings,
            commands::airdrop_share,
            commands::list_actions,
            commands::run_action,
            commands::set_watch_dir,
            commands::get_onboarding,
            commands::mark_onboarding_seen,
            license::license_status,
            license::activate_license,
            license::revalidate_license,
            license::deactivate_license,
            license::open_purchase_page,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
