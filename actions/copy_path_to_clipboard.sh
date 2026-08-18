#!/bin/bash
# Copy the target path to the macOS clipboard.
# pbcopy reads from stdin; -n avoids appending a newline so pastes are clean.
# A trailing newline can corrupt the path when pasted elsewhere.
echo -n "$1" | pbcopy
echo "Copied: $1"
