#!/usr/bin/env bash
set -euo pipefail

# Run from the repository root regardless of where the script was invoked from
# (どこから呼ばれてもリポジトリルートで動くようにする)
cd "$(dirname "$0")/.."

# `set -a` is required: TAURI_SIGNING_PRIVATE_KEY uses $(cat ...) and must be
# exported to the Tauri CLI child process
# (TAURI_SIGNING_PRIVATE_KEY は $(cat ...) なので export が必要)
set -a && source .env.release && set +a

R2_REMOTE="r2:homerun-dist"
DL_BASE="https://homerun-dl.crosslayer.co.jp"

VERSION=$(python3 -c "import json;print(json.load(open('src-tauri/tauri.conf.json'))['version'])")
echo "Building HomeRun v${VERSION}..."

# The signing identity and updater artifacts live in an overlay because both need the
# maintainer's private keys; in the base config they would break everyone else's build
# (署名IDとアップデータ成果物はメンテナの秘密鍵が必要。基本設定に置くと他の人の
#  ビルドが失敗するため、リリース時だけ重ねる)
npm run tauri build -- --target universal-apple-darwin --config src-tauri/tauri.release.conf.json

BUNDLE=src-tauri/target/universal-apple-darwin/release/bundle
APP="${BUNDLE}/macos/HomeRun.app"
DMG="${BUNDLE}/dmg/HomeRun_${VERSION}_universal.dmg"

# Tauri notarizes the .app but NOT the DMG it wraps it in, so the DMG needs its
# own submission or Gatekeeper rejects the download
# (Tauri は .app しか公証しない。DMG は別途出さないと Gatekeeper に弾かれる)
xcrun notarytool submit "$DMG" --keychain-profile "homerun-notary" --wait
xcrun stapler staple "$DMG"

# Gatekeeper acceptance is the only check that actually matters to users
# (ユーザーに関係するのは最終的に Gatekeeper が通るかどうかだけ)
spctl -a -vvv -t install "$APP"
spctl -a -vvv -t install "$DMG"

SIG=$(cat "${BUNDLE}/macos/HomeRun.app.tar.gz.sig")

# mktemp itself cannot take a suffix on macOS, so build the .json path inside a
# temp dir that gets removed whole — appending ".json" to a mktemp file would
# leave the original behind on every run
# (macOS の mktemp は拡張子を付けられない。ファイル名に .json を足すと元ファイルが
#  毎回残るため、ディレクトリごと作って丸ごと消す)
TMPDIR_REL=$(mktemp -d -t homerun-release)
trap 'rm -rf "$TMPDIR_REL"' EXIT
MANIFEST="${TMPDIR_REL}/latest.json"
cat > "$MANIFEST" <<JSON
{
  "version": "${VERSION}",
  "pub_date": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "platforms": {
    "darwin-aarch64": { "signature": "${SIG}", "url": "${DL_BASE}/HomeRun_${VERSION}_universal.app.tar.gz" },
    "darwin-x86_64":  { "signature": "${SIG}", "url": "${DL_BASE}/HomeRun_${VERSION}_universal.app.tar.gz" }
  }
}
JSON

# Upload the artifacts first, latest.json last — otherwise clients can see a
# manifest pointing at a file that is not there yet
# (先に成果物、最後に latest.json。逆だと存在しないファイルを指す manifest が見える)
rclone copy "$DMG" "${R2_REMOTE}/"
rclone copyto "${BUNDLE}/macos/HomeRun.app.tar.gz" "${R2_REMOTE}/HomeRun_${VERSION}_universal.app.tar.gz"
rclone copyto "$MANIFEST" "${R2_REMOTE}/latest.json"

echo "Released v${VERSION} → ${DL_BASE}"
