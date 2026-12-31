<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="128" alt="HomeRunのアイコン">
</p>

# HomeRun

macOS向けの、キーボードで操作するファイルブラウザです。ホームポジションに手を置いたまま、`h` `j` `k` `l` でファイルを移動できます。

[English](README.md)

HomeRunはメニューバーに常駐します。グローバルホットキーで呼び出し、目的の場所へ移動して、もう一度押すと隠れます。

## 機能

- Vimスタイルの移動と、`g` + キーでの登録ディレクトリへのジャンプ
- 現在のフォルダの絞り込みと、ホームディレクトリ全体のあいまい検索
- Quick Look風のプレビューとサムネイルのグリッド表示
- コピー、カット、ペースト、名前の変更、新規作成、ゴミ箱への移動、AirDropをキーボードで操作
- 他のアプリとのドラッグ＆ドロップ
- 選択中のファイルに対して、自作のシェルスクリプトをアクションとして実行
- コンテキストメニューからお気に入りとジャンプ先の登録、フォルダの色の変更
- ホットキー、並び順、フォルダの色、お気に入りを1つのTOMLファイルで設定

## 動作環境

macOS 12.0以降。macOSのAPIを使っているため、WindowsとLinuxでは動きません。

## インストール

[最新版をダウンロード](https://homerun.crosslayer.co.jp)してDMGを開き、HomeRunをApplicationsフォルダにドラッグしてください。Appleの署名と公証を受けていて、更新はアプリ内で行えます。

## ソースからビルドする

Xcode Command Line Tools(`xcode-select --install`)、[Rust](https://rustup.rs)、[Node.js](https://nodejs.org) 18以降が必要です。

```sh
git clone https://github.com/tomohiron907/HomeRun.git
cd HomeRun
npm ci
npm run tauri build -- --bundles app
```

アプリは `src-tauri/target/release/bundle/macos/HomeRun.app` にできます。手元でのビルドはアドホック署名になるため、Apple Developerアカウントは不要です。

## 既定のキー

| キー | 操作 |
| --- | --- |
| `cmd+space` | HomeRunの表示・非表示 |
| `h` / `l` | 親フォルダへ / フォルダに入る・ファイルを開く |
| `j` / `k` | 下へ / 上へ |
| `v` | 項目を1つずつ選択・解除。選んだものはまとめてドラッグ、コピー、カット、削除できる(`cmd`+クリックでも可) |
| `shift+j` / `shift+k` | 範囲で選択(`shift`+クリックでも可) |
| `enter` | 既定のアプリで開く |
| `g` のあとにキー | `[jumps]` のディレクトリへジャンプ |
| `cmd+f` | 現在のフォルダを絞り込み |
| `cmd+shift+f` | あいまい検索 |
| `space` | プレビュー |
| `tab` | グリッド表示 |
| `cmd+j` | コンテキストメニュー |
| `cmd+shift+x` | アクションメニュー |
| `cmd+,` | 設定ファイルを開く |

すべてのキーは、メニューバーのアイコン → **Keyboard Guide…** で確認できます。

macOSでは `cmd+space` がSpotlightに割り当てられています。システム設定 → キーボード → キーボードショートカット → Spotlightでオフにするか、HomeRun側を別のキーに変えてください。

## 設定

初回起動時に `~/.config/HomeRun/config.toml` が作られます。各項目の説明は[既定の設定ファイル](config/default_config.toml)にあります。編集後はHomeRunを再起動してください。

### アクション

`~/.config/HomeRun/actions/` に置いた `.sh` ファイルが、アクションメニューに表示されます。選択中のパスは `$1` で渡されます。

```bash
#!/bin/bash
# ~/.config/HomeRun/actions/open_with_vscode.sh
open -a "Visual Studio Code" "$1"
```

## ネットワーク通信

リリースビルドは、起動時に `homerun-dl.crosslayer.co.jp` で更新を確認します。インストールするのは、ユーザーが選んだときだけです。それ以外の通信はしません。

フォークを配布する場合は、公式ビルドへの更新が案内されないように、`src-tauri/tauri.conf.json` の `identifier` と `plugins.updater` を変更してください。

## 開発に参加する

IssueとPull Requestを歓迎します。

```sh
npm run tauri dev                 # 開発版を起動
npm run build                     # 型チェックとフロントエンドのビルド
cd src-tauri && cargo test        # バックエンドのテスト
```

[Tauri](https://tauri.app)で作っています。Rustのバックエンドは `src-tauri/src`、Reactのフロントエンドは `src` にあります。コードのコメントには「何を」ではなく「なぜ」を、英語、日本語の順で書きます。

`scripts/release.sh` は署名・公証済みの公式ビルドを作るもので、メンテナの鍵が必要です。

## ライセンス

[MIT](LICENSE)
