<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="128" alt="HomeRun icon">
</p>

# HomeRun

A keyboard-first file browser for macOS. Move through your files with `h` `j` `k` `l`, without leaving the home row.

[日本語](README.ja.md)

HomeRun lives in the menu bar. Press a global hotkey to bring it up, go where you need, and press it again to hide it.

## Features

- Vim-style navigation, with `g` + key jumps to your own directories
- Filter the current folder, or fuzzy-find files across your home directory
- Quick Look-style preview and a thumbnail grid view
- Copy, cut, paste, rename, create, move to Trash and AirDrop from the keyboard
- Drag and drop to and from other apps
- Your own shell scripts as actions on the selected file
- Add favorites, color folders and set jump keys from the context menu
- Hotkeys, sort order, folder colors and favorites set in one TOML file

## Requirements

macOS 12.0 or later. HomeRun relies on macOS APIs and does not run on Windows or Linux.

## Install

[Download the latest version](https://homerun.crosslayer.co.jp), open the DMG, and drag HomeRun to Applications. The app is signed and notarized by Apple, and updates itself when you agree to it.

## Build from source

You need the Xcode Command Line Tools (`xcode-select --install`), [Rust](https://rustup.rs) and [Node.js](https://nodejs.org) 18 or later.

```sh
git clone https://github.com/tomohiron907/HomeRun.git
cd HomeRun
npm ci
npm run tauri build -- --bundles app
```

The app is written to `src-tauri/target/release/bundle/macos/HomeRun.app`. A local build is ad-hoc signed, so no Apple Developer account is needed.

## Default keys

| Key | Action |
| --- | --- |
| `cmd+space` | Show or hide HomeRun |
| `h` / `l` | Parent folder / enter folder or open file |
| `j` / `k` | Move down / up |
| `v` | Select or unselect the item, to drag, copy, cut or delete several at once (or `cmd`+click) |
| `shift+j` / `shift+k` | Extend the selection (or `shift`+click) |
| `enter` | Open in the default app |
| `g` then a key | Jump to a directory from `[jumps]` |
| `cmd+f` | Filter the current folder |
| `cmd+shift+f` | Fuzzy finder |
| `space` | Preview |
| `tab` | Grid view |
| `cmd+j` | Context menu |
| `cmd+shift+x` | Actions menu |
| `cmd+,` | Open the config file |

The full list is in the app: menu bar icon → **Keyboard Guide…**

macOS assigns `cmd+space` to Spotlight. Turn that off in System Settings → Keyboard → Keyboard Shortcuts → Spotlight, or choose another key for HomeRun.

## Configuration

HomeRun creates `~/.config/HomeRun/config.toml` on first launch. Every option is described in [the default config](config/default_config.toml). Restart HomeRun after editing.

### Actions

Any `.sh` file in `~/.config/HomeRun/actions/` appears in the actions menu. It receives the selected path as `$1`:

```bash
#!/bin/bash
# ~/.config/HomeRun/actions/open_with_vscode.sh
open -a "Visual Studio Code" "$1"
```

## Network access

A release build checks `homerun-dl.crosslayer.co.jp` for updates when it starts, and installs one only when you ask it to. HomeRun makes no other network requests.

If you distribute a fork, change `identifier` and the `plugins.updater` section in `src-tauri/tauri.conf.json`, so that your users are not offered the official builds.

## Contributing

Issues and pull requests are welcome.

```sh
npm run tauri dev                 # run the app in development
npm run build                     # type-check and build the frontend
cd src-tauri && cargo test        # run the backend tests
```

HomeRun is built with [Tauri](https://tauri.app): the Rust backend is in `src-tauri/src`, and the React frontend is in `src`. Code comments explain why rather than what, in English followed by Japanese.

`scripts/release.sh` makes the official signed and notarized build, and needs the maintainer's keys.

## License

[MIT](LICENSE)
