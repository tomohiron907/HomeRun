#!/bin/bash
# Use ditto to zip because it preserves macOS resource forks and extended attributes.
# The output zip is placed next to the source file, matching Finder's "Compress".
ditto -c -k --sequesterRsrc --keepParent "$1" "${1}.zip"
echo "Compressed: ${1}.zip"
