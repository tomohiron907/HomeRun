#!/bin/bash
# Grant execute permission to the target file.
# Useful for downloaded scripts that arrive without the execute bit set.
# (ダウンロードしたスクリプトなど実行権限のないファイルに実行ビットを付与する)
chmod +x "$1"
echo "Made executable: $1"
