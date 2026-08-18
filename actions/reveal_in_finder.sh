#!/bin/bash
# Open Finder and select (reveal) the target path.
# -R flag selects the item rather than navigating into it.
open -R "$1"
echo "Revealed in Finder: $1"
