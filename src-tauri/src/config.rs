use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

use serde::Deserialize;

// Embed the repository-default config so the binary can self-initialise without
// shipping a separate file alongside it (バイナリに埋め込むことで別ファイルなしで初期設定を配布できる)
const DEFAULT_CONFIG: &str = include_str!("../../config/default_config.toml");

// ── Public value types ────────────────────────────────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SortBy {
    Name,
    Modified,
    Size,
    Created,
    Frecency,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SortOrder {
    Asc,
    Desc,
}

/// Fully-resolved keybindings for file operations; callers never need to deal
/// with missing values after construction (解決済みのキーバインド設定で呼び出し元はOption処理不要)
#[derive(Debug, Clone)]
pub struct OperationKeybindings {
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

impl Default for OperationKeybindings {
    fn default() -> Self {
        Self {
            delete: "cmd+backspace".to_string(),
            copy: "cmd+c".to_string(),
            cut: "cmd+x".to_string(),
            paste: "cmd+v".to_string(),
            quick_look: "space".to_string(),
            rename: "cmd+r".to_string(),
            favorites: "cmd+g".to_string(),
            context_menu: "cmd+j".to_string(),
            new_folder: "cmd+shift+n".to_string(),
            new_file: "cmd+n".to_string(),
            history: "cmd+y".to_string(),
            copy_path: "cmd+p".to_string(),
            grid_mode_toggle: "tab".to_string(),
            fuzzy_finder: "cmd+shift+f".to_string(),
            inline_search: "cmd+f".to_string(),
            open_in_terminal: "cmd+t".to_string(),
            actions: "cmd+shift+x".to_string(),
            airdrop: "cmd+i".to_string(),
            toggle_select: "v".to_string(),
            settings: "cmd+,".to_string(),
        }
    }
}

/// Fully-resolved sort configuration with no Option fields; callers never need
/// to deal with missing values after construction (解決済みの設定値で、呼び出し元はOption処理不要)
#[derive(Debug, Clone, Copy)]
pub struct SortConfig {
    pub sort_by: SortBy,
    pub sort_order: SortOrder,
    pub dirs_first: bool,
}

impl Default for SortConfig {
    fn default() -> Self {
        Self {
            sort_by: SortBy::Name,
            sort_order: SortOrder::Asc,
            dirs_first: true,
        }
    }
}

/// Sort picked in the sort menu. Sent with each listing instead of being written to
/// config.toml so the user's configured order is never lost
/// (メニューで選んだ並び順。設定ファイルの並び順を失わないよう、書き込まず一覧取得のたびに受け取る)
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct SortOverride {
    pub sort_by: SortBy,
    pub sort_order: SortOrder,
}

impl SortConfig {
    pub fn with_override(self, sort: SortOverride) -> Self {
        Self {
            sort_by: sort.sort_by,
            sort_order: sort.sort_order,
            // Asking for e.g. "newest first" means finding one item, which grouping would
            // bury under every folder; only name order reads naturally when grouped
            // (「新しい順」などは目的の1件を探す操作なので、フォルダ優先だと埋もれてしまう。
            //  グループ化が自然なのは名前順だけなので、そのときのみ設定値に従う)
            dirs_first: self.dirs_first && sort.sort_by == SortBy::Name,
        }
    }
}

// ── TOML deserialisation types ────────────────────────────────────────────────

// All fields are Option<> so that per-directory sections can omit fields and
// fall back to [defaults] without TOML parse errors (フィールドをOptionにすることでディレクトリ個別設定で省略したフィールドをデフォルトにフォールバックできる)
#[derive(Debug, Deserialize, Default)]
struct SortConfigPartial {
    sort_by: Option<String>,
    sort_order: Option<String>,
    dirs_first: Option<bool>,
}

#[derive(Debug, Deserialize)]
struct RawAppConfig {
    #[serde(default)]
    defaults: SortConfigPartial,
    // Keys are absolute path strings, matching the path argument passed by the frontend
    #[serde(default)]
    directories: HashMap<String, SortConfigPartial>,
    // Single-character keys mapped to absolute directory paths for the g+key jump feature
    #[serde(default)]
    jumps: HashMap<String, String>,
    #[serde(default)]
    keybindings: RawKeybindingsConfig,
    #[serde(default)]
    fuzzy_finder: RawFuzzyFinderConfig,
    #[serde(default)]
    favorites: RawFavoritesConfig,
    #[serde(default)]
    terminal: RawTerminalConfig,
    #[serde(default)]
    global_shortcut: RawGlobalShortcutConfig,
    // Path → color name (e.g. "orange") for folder icon tinting
    // (フォルダアイコンの色指定: パス → 色名)
    #[serde(default)]
    folder_colors: HashMap<String, String>,
}

#[derive(Debug, Deserialize, Default)]
struct RawFuzzyFinderConfig {
    search_dirs: Option<Vec<String>>,
    max_results: Option<usize>,
    max_depth: Option<usize>,
}

/// Fully-resolved fuzzy finder configuration; callers never need to deal with
/// missing values after construction (解決済みのファジーファインダー設定でOption処理不要)
#[derive(Debug, Clone)]
pub struct FuzzyFinderConfig {
    pub search_dirs: Vec<String>,
    pub max_results: usize,
    pub max_depth: usize,
}

#[derive(Debug, Deserialize, Default)]
struct RawFavoritesConfig {
    directories: Option<Vec<String>>,
}

#[derive(Debug, Deserialize, Default)]
struct RawTerminalConfig {
    app: Option<String>,
}

/// Fully-resolved terminal configuration; callers never need to deal with
/// missing values after construction (解決済みのターミナル設定でOption処理不要)
#[derive(Debug, Clone)]
pub struct TerminalConfig {
    pub app: String,
}

/// Fully-resolved global (system-wide) shortcut configuration; callers never
/// need to deal with missing values after construction (解決済みのグローバルショートカット設定でOption処理不要)
#[derive(Debug, Clone)]
pub struct GlobalShortcutConfig {
    /// Shortcut string in tauri-plugin-global-shortcut syntax, e.g. "cmd+space"
    pub toggle: String,
}

#[derive(Debug, Deserialize, Default)]
struct RawGlobalShortcutConfig {
    toggle: Option<String>,
}

/// Fully-resolved favorites configuration; callers never need to deal with
/// missing values after construction (解決済みのお気に入り設定でOption処理不要)
#[derive(Debug, Clone)]
pub struct FavoritesConfig {
    pub directories: Vec<String>,
}

#[derive(Debug, Deserialize, Default)]
struct RawKeybindingsConfig {
    delete: Option<String>,
    copy: Option<String>,
    cut: Option<String>,
    paste: Option<String>,
    quick_look: Option<String>,
    rename: Option<String>,
    favorites: Option<String>,
    context_menu: Option<String>,
    new_folder: Option<String>,
    new_file: Option<String>,
    history: Option<String>,
    copy_path: Option<String>,
    grid_mode_toggle: Option<String>,
    fuzzy_finder: Option<String>,
    inline_search: Option<String>,
    open_in_terminal: Option<String>,
    actions: Option<String>,
    airdrop: Option<String>,
    toggle_select: Option<String>,
    settings: Option<String>,
}

// ── AppConfig (public) ────────────────────────────────────────────────────────

pub struct AppConfig {
    defaults: SortConfig,
    // Normalised absolute paths → resolved SortConfig
    directories: HashMap<String, SortConfig>,
    // Single-character key → absolute directory path, for the g+key jump shortcuts
    pub jump_targets: HashMap<String, String>,
    pub operation_keybindings: OperationKeybindings,
    pub fuzzy_finder: FuzzyFinderConfig,
    pub favorites: FavoritesConfig,
    pub terminal: TerminalConfig,
    pub global_shortcut: GlobalShortcutConfig,
    // Normalised absolute path → color label (e.g. "orange") for folder icon tinting
    // (フォルダアイコン色指定: 正規化済みパス → 色名)
    pub folder_colors: HashMap<String, String>,
}

impl AppConfig {
    /// Return the sort config for `path`, preferring a per-directory override
    /// when one exists, falling back to [defaults] otherwise.
    pub fn sort_config_for(&self, path: &str) -> SortConfig {
        // Normalize trailing slash so "/foo/" and "/foo" resolve to the same config entry.
        // $HOME has no trailing slash but config keys written as "~/" gain one after expand_tilde,
        // causing a silent mismatch at startup that reverts to the default sort.
        // (起動時に $HOME のスラッシュなしパスと設定キー "~/" のスラッシュありが不一致になるのを防ぐ)
        let normalized = strip_trailing_slash(path);
        self.directories
            .get(normalized)
            .copied()
            .unwrap_or(self.defaults)
    }
}

// ── Loading logic ─────────────────────────────────────────────────────────────

/// Path to the user-editable config file; exposed so the "Settings" command can
/// open it in an external editor (Settingsコマンドから外部エディタで開くため公開する)
pub fn user_config_path() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_default();
    PathBuf::from(home)
        .join(".config")
        .join("HomeRun")
        .join("config.toml")
}

/// Load the user's config file, creating it from the embedded default if absent.
/// Parses failures fall back to hard-coded defaults so the app never crashes on
/// a malformed config (パース失敗時はクラッシュせずデフォルト設定にフォールバックする)
pub fn load_or_init() -> AppConfig {
    let path = user_config_path();

    // Create the config directory and write the default file on first launch
    if !path.exists() {
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir).ok();
        }
        fs::write(&path, DEFAULT_CONFIG).ok();
    }

    let raw_toml = fs::read_to_string(&path).unwrap_or_default();

    match toml::from_str::<RawAppConfig>(&raw_toml) {
        Ok(raw) => build_app_config(raw),
        // A malformed config should never prevent the app from starting
        Err(e) => {
            eprintln!("[HomeRun] config parse error (using defaults): {e}");
            AppConfig {
                defaults: SortConfig::default(),
                directories: HashMap::new(),
                jump_targets: HashMap::new(),
                operation_keybindings: OperationKeybindings::default(),
                fuzzy_finder: default_fuzzy_finder_config(),
                favorites: default_favorites_config(),
                terminal: resolve_terminal_config(RawTerminalConfig::default()),
                global_shortcut: resolve_global_shortcut_config(RawGlobalShortcutConfig::default()),
                folder_colors: HashMap::new(),
            }
        }
    }
}

/// Whether the loader would accept this text instead of falling back to defaults
/// (既定値へのフォールバックなしで読み込める内容かどうか)
pub fn validate(src: &str) -> Result<(), String> {
    toml::from_str::<RawAppConfig>(src)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

fn build_app_config(raw: RawAppConfig) -> AppConfig {
    let defaults = resolve_sort_config(&raw.defaults, SortConfig::default());

    // Trim whitespace, expand `~`, and strip trailing slashes from keys so that
    // "~/Downloads", "~/Downloads/", and accidental spaces all match the same entry.
    // Trailing slashes arise naturally when config uses "~/" which expand_tilde turns
    // into "/Users/name/" — stripping here keeps keys consistent with the paths the
    // frontend sends (which never have a trailing slash except for root "/").
    // (設定の "~/" がexpand_tildeで末尾スラッシュ付きになるため、ここで正規化してパスと一致させる)
    let directories = raw
        .directories
        .into_iter()
        .map(|(k, partial)| {
            let key = normalize_path(&k);
            (key, resolve_sort_config(&partial, defaults))
        })
        .collect();

    let defaults_kb = OperationKeybindings::default();
    let operation_keybindings = OperationKeybindings {
        delete: raw.keybindings.delete.unwrap_or(defaults_kb.delete),
        copy: raw.keybindings.copy.unwrap_or(defaults_kb.copy),
        cut: raw.keybindings.cut.unwrap_or(defaults_kb.cut),
        paste: raw.keybindings.paste.unwrap_or(defaults_kb.paste),
        quick_look: raw.keybindings.quick_look.unwrap_or(defaults_kb.quick_look),
        rename: raw.keybindings.rename.unwrap_or(defaults_kb.rename),
        favorites: raw.keybindings.favorites.unwrap_or(defaults_kb.favorites),
        context_menu: raw
            .keybindings
            .context_menu
            .unwrap_or(defaults_kb.context_menu),
        new_folder: raw.keybindings.new_folder.unwrap_or(defaults_kb.new_folder),
        new_file: raw.keybindings.new_file.unwrap_or(defaults_kb.new_file),
        history: raw.keybindings.history.unwrap_or(defaults_kb.history),
        copy_path: raw.keybindings.copy_path.unwrap_or(defaults_kb.copy_path),
        grid_mode_toggle: raw
            .keybindings
            .grid_mode_toggle
            .unwrap_or(defaults_kb.grid_mode_toggle),
        fuzzy_finder: raw
            .keybindings
            .fuzzy_finder
            .unwrap_or(defaults_kb.fuzzy_finder),
        inline_search: raw
            .keybindings
            .inline_search
            .unwrap_or(defaults_kb.inline_search),
        open_in_terminal: raw
            .keybindings
            .open_in_terminal
            .unwrap_or(defaults_kb.open_in_terminal),
        actions: raw.keybindings.actions.unwrap_or(defaults_kb.actions),
        airdrop: raw.keybindings.airdrop.unwrap_or(defaults_kb.airdrop),
        toggle_select: raw
            .keybindings
            .toggle_select
            .unwrap_or(defaults_kb.toggle_select),
        settings: raw.keybindings.settings.unwrap_or(defaults_kb.settings),
    };

    let fuzzy_finder = resolve_fuzzy_finder_config(raw.fuzzy_finder);
    let favorites = resolve_favorites_config(raw.favorites);
    let terminal = resolve_terminal_config(raw.terminal);
    let global_shortcut = resolve_global_shortcut_config(raw.global_shortcut);

    // Same form as listed paths, so the context menu can tell which folder has a key
    // (コンテキストメニューで登録済みのフォルダを判定できるよう、一覧のパスと同じ形にする)
    let jump_targets = raw
        .jumps
        .into_iter()
        .map(|(key, path)| (key, normalize_path(&path)))
        .collect();

    // Normalize ~ and strip trailing slashes in keys so "/foo/" and "/foo" resolve to the same entry
    // (キーの ~ 展開と末尾スラッシュ除去でパス照合の不一致を防ぐ)
    let folder_colors = raw
        .folder_colors
        .into_iter()
        .map(|(k, v)| {
            let key = normalize_path(&k);
            (key, v)
        })
        .collect();

    AppConfig {
        defaults,
        directories,
        jump_targets,
        operation_keybindings,
        fuzzy_finder,
        favorites,
        terminal,
        global_shortcut,
        folder_colors,
    }
}

fn resolve_global_shortcut_config(raw: RawGlobalShortcutConfig) -> GlobalShortcutConfig {
    GlobalShortcutConfig {
        toggle: raw.toggle.unwrap_or_else(|| "cmd+space".to_string()),
    }
}

fn resolve_terminal_config(raw: RawTerminalConfig) -> TerminalConfig {
    TerminalConfig {
        app: raw.app.unwrap_or_else(|| "Terminal".to_string()),
    }
}

fn default_fuzzy_finder_config() -> FuzzyFinderConfig {
    let home = std::env::var("HOME").unwrap_or_default();
    FuzzyFinderConfig {
        search_dirs: vec![home],
        max_results: 100,
        max_depth: 5,
    }
}

fn resolve_fuzzy_finder_config(raw: RawFuzzyFinderConfig) -> FuzzyFinderConfig {
    let mut defaults = default_fuzzy_finder_config();

    if let Some(dirs) = raw.search_dirs {
        // Expand `~` to $HOME so users can write "~" in the config file
        // (設定ファイルで ~ を使えるよう $HOME に展開する)
        defaults.search_dirs = dirs.into_iter().map(expand_tilde).collect();
    }
    if let Some(max_results) = raw.max_results {
        defaults.max_results = max_results;
    }
    if let Some(max_depth) = raw.max_depth {
        defaults.max_depth = max_depth;
    }
    defaults
}

/// Favorites shown while the config has no list of its own; public so an edit from the menu
/// can write them out (設定に一覧が無いときの既定値。メニューからの編集時に書き出すため公開する)
pub const DEFAULT_FAVORITES: [&str; 4] =
    ["~/Applications", "~/Downloads", "~/Desktop", "~/Documents"];

fn default_favorites_config() -> FavoritesConfig {
    FavoritesConfig {
        directories: DEFAULT_FAVORITES
            .iter()
            .map(|p| normalize_path(p))
            .collect(),
    }
}

fn resolve_favorites_config(raw: RawFavoritesConfig) -> FavoritesConfig {
    match raw.directories {
        Some(dirs) => FavoritesConfig {
            // Expand `~` so users can write "~/Downloads" in the config file;
            // cloud service names ("iCloud Drive" etc.) don't start with `~` so they pass through unchanged
            // (クラウドサービス名は ~ で始まらないのでexpand_tildeを通しても変化しない)
            directories: dirs.iter().map(|d| normalize_path(d)).collect(),
        },
        None => default_favorites_config(),
    }
}

fn expand_tilde(path: String) -> String {
    if path.starts_with('~') {
        let home = std::env::var("HOME").unwrap_or_default();
        format!("{}{}", home, &path[1..])
    } else {
        path
    }
}

/// Turn a path as written in the config into the form listings use, so that "~/A",
/// "~/A/" and "/Users/me/A" compare equal (設定の書き方の違いを吸収し、一覧のパスと比較できる形にする)
pub fn normalize_path(path: &str) -> String {
    strip_trailing_slash(&expand_tilde(path.trim().to_string())).to_string()
}

/// Strip trailing slash unless the path is the filesystem root "/".
/// Used to normalise both config keys and lookup paths so that "/foo/" and "/foo"
/// refer to the same directory entry without requiring callers to be slash-aware.
/// (ルート "/" を除いて末尾スラッシュを除去し、設定キーとパスの不一致を防ぐ)
fn strip_trailing_slash(path: &str) -> &str {
    if path == "/" {
        path
    } else {
        path.trim_end_matches('/')
    }
}

/// Merge a partial (per-directory) config on top of a base config.
/// Fields absent in `partial` inherit from `base` (省略フィールドはbaseから継承する)
fn resolve_sort_config(partial: &SortConfigPartial, base: SortConfig) -> SortConfig {
    let sort_by = partial
        .sort_by
        .as_deref()
        .and_then(parse_sort_by)
        .unwrap_or(base.sort_by);

    let sort_order = partial
        .sort_order
        .as_deref()
        .and_then(parse_sort_order)
        .unwrap_or(base.sort_order);

    let dirs_first = partial.dirs_first.unwrap_or(base.dirs_first);

    SortConfig {
        sort_by,
        sort_order,
        dirs_first,
    }
}

fn parse_sort_by(s: &str) -> Option<SortBy> {
    match s {
        "name" => Some(SortBy::Name),
        "modified" => Some(SortBy::Modified),
        "size" => Some(SortBy::Size),
        "created" => Some(SortBy::Created),
        "frecency" => Some(SortBy::Frecency),
        _ => {
            eprintln!("[HomeRun] unknown sort_by value '{s}', falling back");
            None
        }
    }
}

fn parse_sort_order(s: &str) -> Option<SortOrder> {
    match s {
        "asc" => Some(SortOrder::Asc),
        "desc" => Some(SortOrder::Desc),
        _ => {
            eprintln!("[HomeRun] unknown sort_order value '{s}', falling back");
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // The toggle string is handed straight to the global-shortcut parser, so the
    // documented syntax must actually parse (設定文字列がプラグインのパーサで解釈できることを保証する)
    #[test]
    fn documented_global_shortcut_strings_parse() {
        use std::str::FromStr;
        use tauri_plugin_global_shortcut::Shortcut;
        for s in [
            "cmd+space",
            "alt+space",
            "ctrl+shift+space",
            "cmd+shift+h",
            "f12",
            "cmdOrCtrl+space",
        ] {
            assert!(Shortcut::from_str(s).is_ok(), "failed to parse {s}");
        }
        assert!(Shortcut::from_str("nonsense+space").is_err());
    }

    #[test]
    fn embedded_default_config_parses_and_sets_toggle() {
        let raw: RawAppConfig = toml::from_str(DEFAULT_CONFIG).expect("default config parses");
        let cfg = build_app_config(raw);
        assert_eq!(cfg.global_shortcut.toggle, "cmd+space");
    }

    #[test]
    fn sort_override_accepts_the_menu_payload() {
        let sort: SortOverride =
            serde_json::from_str(r#"{"sort_by":"modified","sort_order":"desc"}"#).unwrap();
        let cfg = SortConfig::default().with_override(sort);
        assert_eq!(cfg.sort_by, SortBy::Modified);
        assert_eq!(cfg.sort_order, SortOrder::Desc);
        assert!(!cfg.dirs_first);
    }

    #[test]
    fn name_override_keeps_configured_dirs_first() {
        let sort = SortOverride {
            sort_by: SortBy::Name,
            sort_order: SortOrder::Desc,
        };
        for dirs_first in [true, false] {
            let base = SortConfig {
                dirs_first,
                ..SortConfig::default()
            };
            assert_eq!(base.with_override(sort).dirs_first, dirs_first);
        }
    }

    #[test]
    fn missing_section_falls_back_to_cmd_space() {
        let raw: RawAppConfig = toml::from_str("").unwrap();
        assert_eq!(build_app_config(raw).global_shortcut.toggle, "cmd+space");
    }
}
