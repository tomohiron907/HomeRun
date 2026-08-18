#!/bin/bash
# Open the target path in Visual Studio Code.
# Uses `open -a` so macOS handles app activation and sandbox correctly.
open -a "Visual Studio Code" "$1"
echo "Opened in VS Code: $1"
