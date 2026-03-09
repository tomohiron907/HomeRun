#!/bin/bash
# Open Finder and select (reveal) the target path.
# -R flag selects the item rather than navigating into it.
# (Finderでファイルを選択状態で表示する。-Rフラグで対象ファイルを選択させる)
open -R "$1"
echo "Revealed in Finder: $1"
