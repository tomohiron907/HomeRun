<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/icon-dark.png">
    <img src="src-tauri/icons/128x128@2x.png" width="128" alt="HomeRunのアイコン">
  </picture>
</p>

<h1 align="center">HomeRun</h1>

<p align="center">
  <b>ホームポジションから、手を離さない。</b><br>
  キーボードで操作する、macOS向けのファイルブラウザ。無料のオープンソースです。
</p>

<p align="center">
  <a href="https://github.com/tomohiron907/HomeRun/blob/main/package.json"><img src="https://img.shields.io/github/package-json/v/tomohiron907/HomeRun?label=version&color=2a5bd7" alt="version"></a>
  <img src="https://img.shields.io/badge/macOS-12%2B-1d1d1f?logo=apple&logoColor=white" alt="macOS 12+">
  <a href="https://tauri.app"><img src="https://img.shields.io/badge/Tauri-2-24C8D8?logo=tauri&logoColor=white" alt="Tauri 2"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3fa66b" alt="MIT"></a>
</p>

<p align="center">
  <a href="https://homerun.crosslayer.co.jp"><img src=".github/assets/download-ja.png" alt="macOS版をダウンロード" height="48"></a>
</p>

<p align="center"><a href="README.md">English</a> · <a href="#インストール">インストール</a> · <a href="#既定のキー">キー</a> · <a href="#設定">設定</a></p>

<p align="center">
  <img src=".github/assets/hero.webp" width="100%" alt="H、J、K、Lでフォルダを移動し、スペースで画像をプレビューして、HomeRunを隠すまで">
</p>

HomeRunはメニューバーに常駐します。グローバルホットキーで呼び出し、`h` `j` `k` `l` で目的の場所へ移動して、もう一度ホットキーを押すと隠れます。マウスに手を伸ばす必要はありません。

## できること

### よく使うフォルダが、自然に上に来る

どのフォルダをいつ開いたかを覚えていて、よく開くフォルダほどリストの上に並びます。いつもの場所には、1、2回のキー操作でたどり着けます。最初はホームと書類フォルダで有効で、他のフォルダも `sort_by = "frecency"` で有効にできます。

<img src=".github/assets/rank.webp" width="100%" alt="Projectsフォルダを開くと、4番目から一番上に移動する様子">

### 集めながら進んで、まとめて貼り付ける

`cmd+c` を押すたびに、前のコピーを上書きせず一時置き場にたまっていきます。いくつものフォルダからファイルを集めて、最後に `cmd+v` を1回押せば全部貼り付けられます。

<img src=".github/assets/stack.webp" width="100%" alt="2つのフォルダから写真3枚とPDFをコピーし、別のフォルダに4つまとめて貼り付ける様子">

### すぐに見つけて、そのまま中身を見る

`cmd+shift+f` で、ホームフォルダ全体をあいまい検索できます。`space` を押せば、画像、PDF、テキストを別のアプリを開かずに確認できます。

<img src=".github/assets/find.webp" width="100%" alt="あいまい検索でdashと入力し、dashboard.pngに移動してプレビューする様子">

### どこへでも一瞬で移動し、すぐに戻る

`g` に続けてキーを押すと、登録したフォルダへジャンプします。`cmd+g` のお気に入りには、手元のフォルダと並んでiCloud Drive、Google Drive、OneDriveも表示できます。`cmd+y` では、最近作業したフォルダの一覧から戻れます。

<img src=".github/assets/jump.webp" width="100%" alt="Downloadsへジャンプし、お気に入りからGoogle Driveを開き、履歴から前のフォルダへ戻る様子">

### 画像を一覧で見渡す

`tab` で、フォルダの中身がサムネイルのグリッドに切り替わります。`h` `j` `k` `l` で、そのまま上下左右に動けます。

<img src=".github/assets/grid.webp" width="100%" alt="写真のフォルダをグリッド表示に切り替えて移動する様子">

### 自作のスクリプトを、アクションにする

シェルスクリプトを保存すると、アクションメニューに加わります。動画で使っているのは次のスクリプトです。

```bash
#!/bin/bash
# ~/.config/HomeRun/actions/resize_for_web.sh
sips -Z 1200 "$1" --out "${1%.png}-web.png" >/dev/null
echo "Resized for web"
```

<img src=".github/assets/actions.webp" width="100%" alt="アクションメニューから、dashboard.pngに対してResize For Webを実行する様子">

<sub>動画は、HomeRun 1.4.0の画面をサンプルのファイルで動かしたものです。背景のデスクトップは描いたものです。</sub>

### ほかにも

- **ファイル操作:** コピー、カット、ペースト、名前の変更、新規作成、ゴミ箱への移動、AirDropをすべてキーボードで
- **複数選択:** `v` で1つずつ、`shift+j` / `shift+k` で範囲を選択
- **ドラッグ＆ドロップ:** 他のアプリとの間で、複数のファイルをまとめて
- **絞り込み:** `cmd+f` で、入力しながら現在のフォルダを絞り込み
- **コンテキストメニュー:** `cmd+j` で、並べ替え、お気に入りの追加、フォルダの色、ジャンプ先のキーを設定
- **ターミナル:** `cmd+t` で、現在のフォルダをTerminal、iTerm、Warp、Ghosttyなど設定したターミナルで開く
- **設定ファイルは1つ:** ホットキー、並び順、色、お気に入りを1つのTOMLファイルで管理

## インストール

1. [最新版をダウンロード](https://homerun.crosslayer.co.jp)して、DMGを開きます。
2. HomeRunをApplicationsフォルダにドラッグして、起動します。
3. `cmd+space` を押します。

macOS 12.0以降が必要です。動作を確認しているのはAppleシリコンのMacです。配布しているアプリはIntelにも対応したユニバーサルビルドですが、Intel Macでは未検証です。Appleの署名と公証を受けていて、更新はアプリ内で行えます。macOSのAPIを使っているため、WindowsとLinuxでは動きません。

> [!IMPORTANT]
> macOSでは `cmd+space` がSpotlightに割り当てられています。システム設定 → キーボード → キーボードショートカット → Spotlightでオフにするか、[設定ファイル](#設定)でHomeRun側を別のキーに変えてください。

## 既定のキー

| 移動 | |
| --- | --- |
| `cmd+space` | HomeRunの表示・非表示 |
| `h` / `l` | 親フォルダへ / フォルダに入る・ファイルを開く |
| `j` / `k` | 下へ / 上へ |
| `g` のあとにキー | `[jumps]` のディレクトリへジャンプ |
| `cmd+g` | お気に入り |
| `cmd+y` | 履歴 |

| 検索と表示 | |
| --- | --- |
| `cmd+f` | 現在のフォルダを絞り込み |
| `cmd+shift+f` | あいまい検索 |
| `space` | プレビュー |
| `tab` | グリッド表示 |

| ファイルの操作 | |
| --- | --- |
| `enter` | 既定のアプリで開く |
| `v` | 項目を選択・解除(`cmd`+クリックでも可) |
| `shift+j` / `shift+k` | 範囲で選択(`shift`+クリックでも可) |
| `cmd+c` / `cmd+x` / `cmd+v` | コピー / カット / ペースト |
| `cmd+r` | 名前の変更 |
| `cmd+n` / `cmd+shift+n` | 新規ファイル / 新規フォルダ |
| `cmd+backspace` | ゴミ箱に入れる |
| `cmd+j` | コンテキストメニュー |
| `cmd+shift+x` | アクションメニュー |
| `cmd+,` | 設定ファイルを開く |

すべてのキーは、メニューバーのアイコン → **Keyboard Guide…** で確認できます。

## 設定

初回起動時に `~/.config/HomeRun/config.toml` が作られます。`cmd+,` で開けます。編集後はHomeRunを再起動してください。

```toml
[global_shortcut]
toggle = "alt+space"

[jumps]               # gに続けて押すキー
p = "~/Projects"
w = "~/Downloads"

[folder_colors]
"~/Projects" = "orange"

[favorites]
directories = ["~/Documents", "~/Projects", "iCloud Drive", "Google Drive"]
```

各項目の説明は[既定の設定ファイル](config/default_config.toml)にあります。

### アクション

`~/.config/HomeRun/actions/` に置いた `.sh` ファイルが、アクションメニューに表示されます。選択中のパスは `$1` で渡され、スクリプトが出力した文字は完了時に表示されます。Compress To Zip、Convert Heic To Png、Open With Vscodeなど、[6つのアクション](actions)が最初から入っています。

## プライバシー

リリースビルドは、起動時に `homerun-dl.crosslayer.co.jp` で更新を確認します。インストールするのは、ユーザーが選んだときだけです。それ以外の通信はしません。

## ソースからビルドする

Xcode Command Line Tools(`xcode-select --install`)、[Rust](https://rustup.rs)、[Node.js](https://nodejs.org) 18以降が必要です。

```sh
git clone https://github.com/tomohiron907/HomeRun.git
cd HomeRun
npm ci
npm run tauri build -- --bundles app
```

アプリは `src-tauri/target/release/bundle/macos/HomeRun.app` にできます。手元でのビルドはアドホック署名になるため、Apple Developerアカウントは不要です。

フォークを配布する場合は、公式ビルドへの更新が案内されないように、`src-tauri/tauri.conf.json` の `identifier` と `plugins.updater` を変更してください。

## 開発に参加する

[Issue](https://github.com/tomohiron907/HomeRun/issues)とPull Requestを歓迎します。

```sh
npm run tauri dev                 # 開発版を起動
npm run build                     # 型チェックとフロントエンドのビルド
cd src-tauri && cargo test        # バックエンドのテスト
```

[Tauri](https://tauri.app)で作っています。Rustのバックエンドは `src-tauri/src`、Reactのフロントエンドは `src` にあります。コードのコメントには「何を」ではなく「なぜ」を、英語、日本語の順で書きます。

`scripts/release.sh` は署名・公証済みの公式ビルドを作るもので、メンテナの鍵が必要です。

## ライセンス

[MIT](LICENSE)
