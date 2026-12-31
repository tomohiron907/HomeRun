//! Edits to the user's config.toml made from the UI. The file is hand-written, so every
//! edit works on the parsed document and leaves unrelated lines and comments alone
//! (UIからのconfig.toml編集。手書きのファイルなので、無関係な行とコメントには触れない)

use std::fs;
use std::path::Path;
use std::sync::Mutex;

use toml_edit::{Array, Document, Item, RawString, Table, TableLike, Value};

use crate::config::{self, normalize_path};

// Two quick menu actions would otherwise read the same file and the second write would
// drop the first (連続操作で同じ内容を読み、後の書き込みが先の変更を消すのを防ぐ)
static WRITE_LOCK: Mutex<()> = Mutex::new(());

pub fn set_favorite(path: &str, favorite: bool) -> Result<(), String> {
    update(|src| with_favorite(src, path, favorite))
}

/// `None` removes the color (Noneで色の指定を消す)
pub fn set_folder_color(path: &str, color: Option<&str>) -> Result<(), String> {
    update(|src| with_folder_color(src, path, color))
}

/// `None` removes the folder's key. A key that already jumps to another folder is only
/// taken over when `replace` is set (Noneで解除。他のフォルダが使用中のキーはreplace指定時のみ上書き)
pub fn set_jump_key(path: &str, key: Option<&str>, replace: bool) -> Result<(), String> {
    update(|src| with_jump_key(src, path, key, replace))
}

fn update(edit: impl FnOnce(&str) -> Result<String, String>) -> Result<(), String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    // Creates the file on a fresh install so there is something to edit
    // (初回起動直後でも編集対象があるよう、無ければ作らせる)
    config::load_or_init();
    update_file(&config::user_config_path(), edit)
}

fn update_file(
    path: &Path,
    edit: impl FnOnce(&str) -> Result<String, String>,
) -> Result<(), String> {
    // Dotfile setups symlink the config; renaming over the link would detach it from the
    // repository it points to (dotfiles管理のシンボリックリンクを実ファイルで潰さない)
    let target = fs::canonicalize(path).map_err(|e| format!("Couldn't open config.toml: {e}"))?;
    let src = fs::read_to_string(&target).map_err(|e| format!("Couldn't read config.toml: {e}"))?;

    // The loader silently uses defaults for a file it can't read, so an edit made on top of
    // one would appear to do nothing (読めない設定は既定値で動くため、編集しても効いて見えない)
    config::validate(&src)
        .map_err(|_| "config.toml has an error. Fix it, then try again".to_string())?;
    let edited = edit(&src)?;
    config::validate(&edited).map_err(|e| format!("Couldn't update config.toml: {e}"))?;
    if edited == src {
        return Ok(());
    }

    // Listings read the config at any moment, so it must never be seen half-written
    // (一覧取得のたびに読まれるため、書きかけの状態を見せないよう置き換えで更新する)
    let temp = target.with_file_name(".config.toml.tmp");
    let result = fs::write(&temp, edited)
        .and_then(|_| fs::set_permissions(&temp, fs::metadata(&target)?.permissions()))
        .and_then(|_| fs::rename(&temp, &target));
    if result.is_err() {
        fs::remove_file(&temp).ok();
    }
    result.map_err(|e| format!("Couldn't write config.toml: {e}"))
}

// ── Document edits ────────────────────────────────────────────────────────────

fn parse(src: &str) -> Result<Document, String> {
    src.parse::<Document>().map_err(|e| e.to_string())
}

/// Write paths the way the default config does, so the file stays portable between Macs
/// (既定の設定と同じ書き方に揃え、別のMacでも使い回せるようにする)
fn with_tilde(path: &str) -> String {
    let home = std::env::var("HOME").unwrap_or_default();
    let home = home.trim_end_matches('/');
    match path.strip_prefix(home) {
        Some(rest) if !home.is_empty() && (rest.is_empty() || rest.starts_with('/')) => {
            format!("~{rest}")
        }
        _ => path.to_string(),
    }
}

fn section<'a>(doc: &'a mut Document, name: &str) -> Result<&'a mut dyn TableLike, String> {
    doc.entry(name)
        .or_insert(Item::Table(Table::new()))
        .as_table_like_mut()
        .ok_or_else(|| format!("[{name}] in config.toml is not a table"))
}

fn with_folder_color(src: &str, path: &str, color: Option<&str>) -> Result<String, String> {
    let mut doc = parse(src)?;
    let wanted = normalize_path(path);
    let table = section(&mut doc, "folder_colors")?;

    // "~/A" and "/Users/me/A/" are the same folder, and which one wins is undefined
    // (同じフォルダが別の書き方で重複していると、どちらが使われるか不定になる)
    let mut keys: Vec<String> = table
        .iter()
        .map(|(k, _)| k.to_string())
        .filter(|k| normalize_path(k) == wanted)
        .collect();

    if let Some(color) = color {
        if keys.is_empty() {
            table.insert(&with_tilde(&wanted), toml_edit::value(color));
        } else {
            let key = keys.remove(0);
            set_value(table, &key, color);
        }
    }

    Ok(render_without(doc, "folder_colors", &keys))
}

fn with_jump_key(
    src: &str,
    path: &str,
    key: Option<&str>,
    replace: bool,
) -> Result<String, String> {
    // The UI matches one key press, so any other name would be written but never fire
    // (1回のキー入力と照合されるため、それ以外の名前は書けても動かない)
    if key.is_some_and(|k| k.len() != 1 || !k.as_bytes()[0].is_ascii_graphic()) {
        return Err("A jump key must be a single letter, number or symbol".to_string());
    }

    let mut doc = parse(src)?;
    let wanted = normalize_path(path);
    let table = section(&mut doc, "jumps")?;

    // A folder keeps one key, so choosing a new one moves it instead of piling keys up
    // (キーは1フォルダ1つとし、選び直したときに古いキーが残り続けないようにする)
    let old_keys: Vec<String> = table
        .iter()
        .filter(|(k, v)| Some(*k) != key && v.as_str().is_some_and(|s| normalize_path(s) == wanted))
        .map(|(k, _)| k.to_string())
        .collect();

    if let Some(key) = key {
        match table.get(key).and_then(Item::as_str).map(str::to_string) {
            Some(used_by) if normalize_path(&used_by) == wanted => {}
            // The file may have been edited since the UI read it, so the check that
            // protects an existing key has to happen here
            // (UIが読んだ後に編集されている可能性があるため、既存キーの保護はここで判定する)
            Some(used_by) if !replace => {
                return Err(format!("\"{key}\" already jumps to {used_by}"));
            }
            Some(_) => set_value(table, key, &with_tilde(&wanted)),
            None => {
                table.insert(key, toml_edit::value(with_tilde(&wanted)));
            }
        }
    }
    Ok(render_without(doc, "jumps", &old_keys))
}

fn set_value(table: &mut dyn TableLike, key: &str, value: &str) {
    if let Some(old) = table.get_mut(key).and_then(Item::as_value_mut) {
        // Assigning alone would drop a comment after the value
        // (代入だけでは値の後ろのコメントが消える)
        let decor = old.decor().clone();
        *old = value.into();
        *old.decor_mut() = decor;
    }
}

/// The document as text, minus the given entries of one section (指定した項目を除いた全文)
fn render_without(mut doc: Document, section: &str, keys: &[String]) -> String {
    if !doc[section].is_table() {
        if let Some(table) = doc[section].as_table_like_mut() {
            for key in keys {
                table.remove(key);
            }
        }
        return doc.to_string();
    }

    // toml_edit ties the comment lines above an entry to that entry, and they are often a
    // heading for the whole group. Marking the entry and dropping only its line keeps them
    // (上の行のコメントは項目に紐づき一緒に消えるが、グループの見出しであることも多い。
    //  目印を付けて該当行だけを落とし、コメントは残す)
    let marker = "\u{1}homerun-removed\u{1}";
    let rendered_marker = Value::from(marker).to_string();
    for key in keys {
        doc[section][key.as_str()] = toml_edit::value(marker);
    }
    let text = doc.to_string();
    text.split_inclusive('\n')
        .filter(|line| !line.contains(rendered_marker.trim()))
        .collect()
}

fn with_favorite(src: &str, path: &str, favorite: bool) -> Result<String, String> {
    let mut doc = parse(src)?;
    let wanted = normalize_path(path);
    let table = section(&mut doc, "favorites")?;

    // Without this list the app shows built-in favorites, which writing just the new
    // folder would wipe out (この欄が無い間は既定の一覧が使われるため、1件だけ書くと既定分が消える)
    if table.get("directories").is_none() {
        let defaults: Array = config::DEFAULT_FAVORITES.iter().copied().collect();
        table.insert("directories", toml_edit::value(defaults));
    }
    let list = table
        .get_mut("directories")
        .and_then(Item::as_array_mut)
        .ok_or("favorites.directories in config.toml is not a list")?;

    let is_wanted = |v: &Value| v.as_str().is_some_and(|s| normalize_path(s) == wanted);
    if favorite {
        if !list.iter().any(is_wanted) {
            push_keeping_comments(list, &with_tilde(&wanted));
        }
    } else {
        // Back to front so the remaining positions stay valid (後ろから消して位置のずれを防ぐ)
        for index in (0..list.len()).rev() {
            if list.get(index).is_some_and(is_wanted) {
                remove_keeping_comments(list, index);
            }
        }
    }
    Ok(doc.to_string())
}

// A comment after `"a",` is stored in front of the next element, or behind the last one, so
// plain push and remove would move it to the wrong line. The helpers below split the text
// around an element at the line break and hand each part to the line it belongs to
// (`"a",` の後ろのコメントは次の要素の前(最後なら配列の末尾)に保存される。単純な追加や削除では
//  別の行に移ってしまうため、改行で分けて本来の行に戻す)

fn text(raw: Option<&RawString>) -> String {
    raw.and_then(RawString::as_str)
        .unwrap_or_default()
        .to_string()
}

/// Everything between the last element and the closing bracket (最後の要素から閉じ括弧まで)
fn text_after_last(list: &Array) -> String {
    let suffix = list.iter().last().map(|v| text(v.decor().suffix()));
    suffix.unwrap_or_default() + &text(Some(list.trailing()))
}

fn push_keeping_comments(list: &mut Array, path: &str) {
    let after = text_after_last(list);
    let last_prefix = list.iter().last().map(|v| text(v.decor().prefix()));
    let last_prefix = last_prefix.unwrap_or_default();

    let prefix = if last_prefix.contains('\n') || after.contains('\n') {
        let indent = match last_prefix.rsplit_once('\n') {
            Some((_, indent)) => indent,
            None => "    ",
        };
        let (same_line, rest) = after.split_at(after.find('\n').unwrap_or(after.len()));
        list.set_trailing(rest);
        format!("{}\n{indent}", same_line.trim_end())
    } else {
        list.set_trailing(after.as_str());
        if list.is_empty() { "" } else { " " }.to_string()
    };

    let last = list.len().checked_sub(1).and_then(|i| list.get_mut(i));
    if let Some(last) = last {
        last.decor_mut().set_suffix("");
    }
    list.push_formatted(Value::from(path).decorated(prefix, ""));
}

fn remove_keeping_comments(list: &mut Array, index: usize) {
    let is_last = index + 1 == list.len();
    let before = list
        .get(index)
        .map(|v| text(v.decor().prefix()))
        .unwrap_or_default();
    let after = if is_last {
        text_after_last(list)
    } else {
        list.get(index + 1)
            .map(|v| text(v.decor().prefix()))
            .unwrap_or_default()
    };

    let joined = match (after.find('\n'), before.rfind('\n')) {
        // Up to its first line break `after` is the removed element's own comment
        // (afterの最初の改行までは、消す要素自身のコメント)
        (Some(own_end), Some(line_start)) => {
            format!("{}{}", &before[..line_start], &after[own_end..])
        }
        (Some(own_end), None) => after[own_end..].to_string(),
        (None, Some(_)) if !is_last || before.contains('#') => before,
        (None, None) if index == 0 && !is_last => before,
        (None, _) => after,
    };

    list.remove(index);
    if is_last {
        list.set_trailing(joined);
    } else if let Some(next) = list.get_mut(index) {
        next.decor_mut().set_prefix(joined);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DEFAULT: &str = include_str!("../../config/default_config.toml");

    fn home(rest: &str) -> String {
        format!("{}{rest}", std::env::var("HOME").unwrap())
    }

    /// Lines only in `a`, then lines only in `b` (片方にしかない行)
    fn changed(a: &str, b: &str) -> (Vec<String>, Vec<String>) {
        let only = |x: &str, y: &str| {
            let mut rest: Vec<&str> = y.lines().collect();
            x.lines()
                .filter(|l| match rest.iter().position(|r| r == l) {
                    Some(i) => {
                        rest.remove(i);
                        false
                    }
                    None => true,
                })
                .map(str::to_string)
                .collect()
        };
        (only(a, b), only(b, a))
    }

    #[test]
    fn color_changes_touch_only_their_own_line() {
        let out = with_folder_color(DEFAULT, &home("/Downloads"), Some("red")).unwrap();
        let (gone, new) = changed(DEFAULT, &out);
        assert_eq!(gone, [r#""~/Downloads" = "blue""#]);
        assert_eq!(new, [r#""~/Downloads" = "red""#]);

        let out = with_folder_color(DEFAULT, &home("/仕事 用"), Some("red")).unwrap();
        let (gone, new) = changed(DEFAULT, &out);
        assert!(gone.is_empty());
        assert_eq!(new, [r#""~/仕事 用" = "red""#]);

        let out = with_folder_color(DEFAULT, &home("/Documents"), None).unwrap();
        let (gone, new) = changed(DEFAULT, &out);
        assert_eq!(gone, [r#""~/Documents" = "blue""#]);
        assert!(new.is_empty());
    }

    #[test]
    fn color_edits_keep_comments_and_merge_duplicates() {
        let abs = home("/A/");
        let src = format!(
            "[folder_colors]\n# work\n\"~/A\" = \"blue\" # a\n\"{abs}\" = \"red\"\n\"~/B\" = \"red\"\n"
        );
        assert_eq!(
            with_folder_color(&src, &home("/A"), Some("pink")).unwrap(),
            "[folder_colors]\n# work\n\"~/A\" = \"pink\" # a\n\"~/B\" = \"red\"\n"
        );
        assert_eq!(
            with_folder_color(&src, &home("/A"), None).unwrap(),
            "[folder_colors]\n# work\n\"~/B\" = \"red\"\n"
        );
    }

    #[test]
    fn color_works_without_a_section_and_with_an_inline_one() {
        let out = with_folder_color("[jumps]\nh = \"~/\"", "/opt/x", Some("red")).unwrap();
        assert_eq!(
            out,
            "[jumps]\nh = \"~/\"\n\n[folder_colors]\n\"/opt/x\" = \"red\"\n"
        );
        let out = with_folder_color("folder_colors = { \"/a\" = \"red\" }\n", "/a", None).unwrap();
        config::validate(&out).unwrap();
        assert!(!out.contains("red"));
    }

    #[test]
    fn jump_keys_are_added_moved_and_removed() {
        let projects = home("/Projects");
        let added = with_jump_key(DEFAULT, &projects, Some("p"), false).unwrap();
        let (gone, new) = changed(DEFAULT, &added);
        assert!(gone.is_empty());
        assert_eq!(new, [r#"p = "~/Projects""#]);

        let moved = with_jump_key(&added, &projects, Some("."), false).unwrap();
        let (gone, new) = changed(&added, &moved);
        assert_eq!(gone, [r#"p = "~/Projects""#]);
        assert_eq!(new, [r#""." = "~/Projects""#]);

        let removed = with_jump_key(&moved, &projects, None, false).unwrap();
        assert_eq!(removed, DEFAULT);
        // Written as "~/" in the default file (既定では末尾スラッシュ付きで書かれている)
        let removed = with_jump_key(DEFAULT, &home(""), None, false).unwrap();
        assert_eq!(changed(DEFAULT, &removed).0, [r#"h = "~/""#]);
    }

    #[test]
    fn a_used_jump_key_is_only_replaced_on_request() {
        let src = "[jumps]\n# main\na = \"~/A\" # a\nb = \"~/B\"\n";
        assert!(with_jump_key(src, &home("/B"), Some("a"), false).is_err());
        assert_eq!(
            with_jump_key(src, &home("/B"), Some("a"), true).unwrap(),
            "[jumps]\n# main\na = \"~/B\" # a\n"
        );
        assert_eq!(
            with_jump_key(src, &home("/A"), Some("a"), false).unwrap(),
            src
        );
    }

    #[test]
    fn every_key_the_menu_accepts_can_be_written() {
        for key in (b'!'..=b'~').map(|b| (b as char).to_string()) {
            let out = with_jump_key("", "/a", Some(&key), false).unwrap();
            config::validate(&out).unwrap();
            assert_eq!(parse(&out).unwrap()["jumps"][&key].as_str(), Some("/a"));
            let out = with_jump_key(&out, "/a", None, false).unwrap();
            assert_eq!(out, "[jumps]\n");
        }
        for key in ["", " ", "ab", "あ"] {
            assert!(with_jump_key("", "/a", Some(key), false).is_err());
        }
        let inline = "jumps = { a = \"/a\" }\n";
        let out = with_jump_key(inline, "/a", Some("b"), false).unwrap();
        config::validate(&out).unwrap();
        assert!(out.contains("b = ") && !out.contains("a = "));
    }

    #[test]
    fn favorite_round_trip_restores_the_default_file() {
        let added = with_favorite(DEFAULT, &home("/Projects"), true).unwrap();
        let (gone, new) = changed(DEFAULT, &added);
        assert!(gone.is_empty());
        assert_eq!(new, [r#"    "~/Projects","#]);
        let removed = with_favorite(&added, &home("/Projects"), false).unwrap();
        assert_eq!(removed, DEFAULT);
    }

    const COMMENTED: &str = "[favorites]\ndirectories = [\n    \"~/A\", # a\n    # group\n    \"~/B\", # b\n    \"~/C\", # c\n    # end\n]\n";

    #[test]
    fn removing_a_favorite_keeps_the_other_comments_in_place() {
        for (name, line) in [
            ("/A", "    \"~/A\", # a\n"),
            ("/B", "    \"~/B\", # b\n"),
            ("/C", "    \"~/C\", # c\n"),
        ] {
            assert_eq!(
                with_favorite(COMMENTED, &home(name), false).unwrap(),
                COMMENTED.replace(line, "")
            );
        }
    }

    #[test]
    fn adding_a_favorite_keeps_the_comment_after_the_last_one() {
        assert_eq!(
            with_favorite(COMMENTED, &home("/D"), true).unwrap(),
            COMMENTED.replace("# c\n", "# c\n    \"~/D\",\n")
        );
        // No comma after the last entry (最後の要素にカンマが無い場合)
        let src = "[favorites]\ndirectories = [\n  \"~/A\" # a\n]\n";
        let added = with_favorite(src, &home("/D"), true).unwrap();
        assert_eq!(
            added,
            "[favorites]\ndirectories = [\n  \"~/A\", # a\n  \"~/D\"\n]\n"
        );
        config::validate(&with_favorite(&added, &home("/D"), false).unwrap()).unwrap();
    }

    #[test]
    fn single_line_and_empty_lists_stay_tidy() {
        let list = |s: &str| format!("[favorites]\ndirectories = {s}\n");
        for (before, name, favorite, after) in [
            (r#"["~/A", "~/B"]"#, "/C", true, r#"["~/A", "~/B", "~/C"]"#),
            (r#"["~/A", "~/B"]"#, "/A", false, r#"["~/B"]"#),
            (r#"["~/A", "~/B"]"#, "/B", false, r#"["~/A"]"#),
            (r#"["~/A/"]"#, "/A", true, r#"["~/A/"]"#),
            (r#"["~/A/"]"#, "/A", false, "[]"),
            ("[]", "/A", true, r#"["~/A"]"#),
        ] {
            assert_eq!(
                with_favorite(&list(before), &home(name), favorite).unwrap(),
                list(after)
            );
        }
    }

    #[test]
    fn first_favorite_keeps_the_built_in_ones() {
        let out = with_favorite("", &home("/Projects"), true).unwrap();
        for name in config::DEFAULT_FAVORITES {
            assert!(out.contains(name), "{name} missing from {out}");
        }
        assert!(out.contains("~/Projects"));
        let out = with_favorite("", &home("/Desktop"), false).unwrap();
        assert!(!out.contains("~/Desktop") && out.contains("~/Downloads"));
    }

    #[test]
    fn files_with_errors_are_left_alone_and_symlinks_survive() {
        let dir = std::env::temp_dir().join(format!("homerun-config-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let real = dir.join("real.toml");
        let link = dir.join("config.toml");
        fs::write(&real, "[folder_colors\n").unwrap();
        std::os::unix::fs::symlink(&real, &link).unwrap();

        let edit = |src: &str| with_folder_color(src, "/a", Some("red"));
        assert!(update_file(&link, edit).is_err());
        assert_eq!(fs::read_to_string(&real).unwrap(), "[folder_colors\n");

        fs::write(&real, "").unwrap();
        update_file(&link, edit).unwrap();
        assert!(fs::symlink_metadata(&link).unwrap().is_symlink());
        assert!(fs::read_to_string(&real).unwrap().contains("red"));
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 2);
        fs::remove_dir_all(&dir).unwrap();
    }
}
