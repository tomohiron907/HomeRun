<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/icon-dark.png">
    <img src="src-tauri/icons/128x128@2x.png" width="128" alt="HomeRun icon">
  </picture>
</p>

<h1 align="center">HomeRun</h1>

<p align="center">
  <b>Stay on the home row.</b><br>
  A keyboard-first file browser for macOS. Free and open source.
</p>

<p align="center">
  <a href="https://github.com/tomohiron907/HomeRun/blob/main/package.json"><img src="https://img.shields.io/github/package-json/v/tomohiron907/HomeRun?label=version&color=2a5bd7" alt="version"></a>
  <img src="https://img.shields.io/badge/macOS-12%2B-1d1d1f?logo=apple&logoColor=white" alt="macOS 12+">
  <a href="https://tauri.app"><img src="https://img.shields.io/badge/Tauri-2-24C8D8?logo=tauri&logoColor=white" alt="Tauri 2"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3fa66b" alt="MIT"></a>
</p>

<p align="center">
  <a href="https://homerun.crosslayer.co.jp"><img src=".github/assets/download.png" alt="Download for macOS" height="48"></a>
</p>

<p align="center"><a href="README.ja.md">日本語</a> · <a href="#install">Install</a> · <a href="#default-keys">Keys</a> · <a href="#configuration">Configuration</a></p>

<p align="center">
  <img src=".github/assets/hero.webp" width="100%" alt="Moving through folders with H, J, K and L, previewing an image with space, then hiding HomeRun">
</p>

HomeRun lives in the menu bar. Press a global hotkey to bring it up, go where you need with `h` `j` `k` `l`, and press the hotkey again to hide it. You never have to reach for the mouse.

## What you can do

### The folders you use most rise to the top

HomeRun remembers which folders you open and how recently. The ones you keep going back to move up the list by themselves, so they are only a key or two away. This is on for your home and Documents folders, and you can turn it on for any other with `sort_by = "frecency"`.

<img src=".github/assets/rank.webp" width="100%" alt="Opening the Projects folder moves it from fourth place to the top of the list">

### Collect files as you go, paste once

Each `cmd+c` adds to a tray instead of replacing the last copy. Pick up files from as many folders as you like, then drop them all with one `cmd+v`.

<img src=".github/assets/stack.webp" width="100%" alt="Copying three photos and a PDF from two folders, then pasting all four into a third">

### Find any file, then look inside

`cmd+shift+f` fuzzy-finds across your home folder. Press `space` to preview images, PDFs and text without opening another app.

<img src=".github/assets/find.webp" width="100%" alt="Typing dash in the fuzzy finder, jumping to dashboard.png and previewing it">

### Jump anywhere, and back again

Press `g` and a key to jump to a folder you chose. `cmd+g` opens your favorites, with iCloud Drive, Google Drive and OneDrive next to your local folders. `cmd+y` lists the folders you have been working in.

<img src=".github/assets/jump.webp" width="100%" alt="Jumping to Downloads, opening Google Drive from favorites, then returning to an earlier folder from history">

### See every picture at once

`tab` switches the folder to a thumbnail grid. `h` `j` `k` `l` still work, now in four directions.

<img src=".github/assets/grid.webp" width="100%" alt="Switching a folder of photos to a grid and moving around it">

### Turn your own scripts into actions

Save a shell script, and it joins the actions menu. Here is the one in the clip:

```bash
#!/bin/bash
# ~/.config/HomeRun/actions/resize_for_web.sh
sips -Z 1200 "$1" --out "${1%.png}-web.png" >/dev/null
echo "Resized for web"
```

<img src=".github/assets/actions.webp" width="100%" alt="Running a Resize For Web script on dashboard.png from the actions menu">

<sub>The clips show the HomeRun 1.4.0 interface with sample files, on a drawn desktop.</sub>

### And the rest

- **File operations:** copy, cut, paste, rename, create, move to Trash and AirDrop, all from the keyboard
- **Multiple selection:** mark items one by one with `v`, or a range with `shift+j` / `shift+k`
- **Drag and drop:** to and from other apps, several files at a time
- **Filter:** `cmd+f` narrows down the current folder as you type
- **Context menu:** `cmd+j` sorts the folder, adds favorites, colors folders and sets jump keys
- **Terminal:** `cmd+t` opens the current folder in Terminal, iTerm, Warp, Ghostty or another terminal you set
- **One config file:** hotkeys, sort order, colors and favorites live in a single TOML file

## Install

1. [Download the latest version](https://homerun.crosslayer.co.jp) and open the DMG.
2. Drag HomeRun to Applications and launch it.
3. Press `cmd+space`.

HomeRun needs macOS 12.0 or later. It is developed and tested on Apple silicon. The download is a universal build that includes Intel, but it has not been tested on an Intel Mac. The app is signed and notarized by Apple, and updates itself when you agree to it. HomeRun relies on macOS APIs and does not run on Windows or Linux.

> [!IMPORTANT]
> macOS assigns `cmd+space` to Spotlight. Turn that off in System Settings → Keyboard → Keyboard Shortcuts → Spotlight, or choose another key for HomeRun in [the config file](#configuration).

## Default keys

| Move | |
| --- | --- |
| `cmd+space` | Show or hide HomeRun |
| `h` / `l` | Parent folder / enter folder or open file |
| `j` / `k` | Move down / up |
| `g` then a key | Jump to a directory from `[jumps]` |
| `cmd+g` | Favorites |
| `cmd+y` | History |

| Find and view | |
| --- | --- |
| `cmd+f` | Filter the current folder |
| `cmd+shift+f` | Fuzzy finder |
| `space` | Preview |
| `tab` | Grid view |

| Act on files | |
| --- | --- |
| `enter` | Open in the default app |
| `v` | Select or unselect the item (or `cmd`+click) |
| `shift+j` / `shift+k` | Extend the selection (or `shift`+click) |
| `cmd+c` / `cmd+x` / `cmd+v` | Copy / cut / paste |
| `cmd+r` | Rename |
| `cmd+n` / `cmd+shift+n` | New file / new folder |
| `cmd+backspace` | Move to Trash |
| `cmd+j` | Context menu |
| `cmd+shift+x` | Actions menu |
| `cmd+,` | Open the config file |

The full list is in the app: menu bar icon → **Keyboard Guide…**

## Configuration

HomeRun creates `~/.config/HomeRun/config.toml` on first launch. Press `cmd+,` to open it, and restart HomeRun after editing.

```toml
[global_shortcut]
toggle = "alt+space"

[jumps]               # press g, then the key
p = "~/Projects"
w = "~/Downloads"

[folder_colors]
"~/Projects" = "orange"

[favorites]
directories = ["~/Documents", "~/Projects", "iCloud Drive", "Google Drive"]
```

Every option is described in [the default config](config/default_config.toml).

### Actions

Any `.sh` file in `~/.config/HomeRun/actions/` appears in the actions menu. It receives the selected path as `$1`, and what it prints is shown when it finishes. HomeRun comes with [six to start from](actions), including Compress To Zip, Convert Heic To Png and Open With Vscode.

## Privacy

A release build checks `homerun-dl.crosslayer.co.jp` for updates when it starts, and installs one only when you ask it to. HomeRun makes no other network requests.

## Build from source

You need the Xcode Command Line Tools (`xcode-select --install`), [Rust](https://rustup.rs) and [Node.js](https://nodejs.org) 18 or later.

```sh
git clone https://github.com/tomohiron907/HomeRun.git
cd HomeRun
npm ci
npm run tauri build -- --bundles app
```

The app is written to `src-tauri/target/release/bundle/macos/HomeRun.app`. A local build is ad-hoc signed, so no Apple Developer account is needed.

If you distribute a fork, change `identifier` and the `plugins.updater` section in `src-tauri/tauri.conf.json`, so that your users are not offered the official builds.

## Contributing

[Issues](https://github.com/tomohiron907/HomeRun/issues) and pull requests are welcome.

```sh
npm run tauri dev                 # run the app in development
npm run build                     # type-check and build the frontend
cd src-tauri && cargo test        # run the backend tests
```

HomeRun is built with [Tauri](https://tauri.app): the Rust backend is in `src-tauri/src`, and the React frontend is in `src`. Code comments explain why rather than what, in English followed by Japanese.

`scripts/release.sh` makes the official signed and notarized build, and needs the maintainer's keys.

## License

[MIT](LICENSE)
