#!/bin/bash
# Use ditto to zip because it preserves macOS resource forks and extended attributes.
# The output zip is placed next to the source file.
# (Finderの"圧縮"と同等: リソースフォークと拡張属性を保持してzipを生成する)
ditto -c -k --sequesterRsrc --keepParent "$1" "${1}.zip"
echo "Compressed: ${1}.zip"
