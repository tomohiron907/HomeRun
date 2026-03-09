#!/bin/bash
# Convert a HEIC image to PNG using the built-in sips utility.
# sips is always available on macOS without extra dependencies.
# The output path strips the .HEIC extension and replaces it with .png.
# (macOS標準のsipsでHEICをPNGに変換する。外部ツール不要。拡張子を.pngに変えて出力する)
sips -s format png "$1" --out "${1%.HEIC}.png"
echo "Converted: ${1%.HEIC}.png"
