#!/bin/bash
# Copy the target path to the macOS clipboard.
# pbcopy reads from stdin; -n avoids appending a newline so pastes are clean.
# (改行なしでパスをクリップボードにコピーする。改行があると貼り付け時にpathが壊れる場合がある)
echo -n "$1" | pbcopy
echo "Copied: $1"
