import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { FileEntry } from "../types";

// Module-level cache survives directory navigation since file type icons are immutable.
// No cache invalidation is needed.
const iconCache = new Map<string, string>();

// Prevent duplicate IPC calls when multiple entries share the same extension
const pending = new Set<string>();

export function cacheKeyFor(entry: FileEntry): string {
  if (entry.is_dir) return "__dir__";
  return entry.extension ? entry.extension.toLowerCase() : "__file__";
}

function representativePath(entries: FileEntry[], key: string): string | undefined {
  return entries.find((e) => cacheKeyFor(e) === key)?.path;
}

export function useFileIcons(entries: FileEntry[]): Map<string, string> {
  // Dummy state only used to trigger re-renders when new icons arrive
  const [, bump] = useState(0);

  useEffect(() => {
    const missing = [...new Set(entries.map(cacheKeyFor))].filter(
      (key) => !iconCache.has(key) && !pending.has(key)
    );
    if (missing.length === 0) return;

    missing.forEach((key) => {
      const path = representativePath(entries, key);
      if (!path) return;
      pending.add(key);
      invoke<string>("get_file_icon", { path })
        .then((url) => {
          iconCache.set(key, url);
          pending.delete(key);
          bump((n) => n + 1);
        })
        .catch(() => {
          // Do not cache errors so the next directory load can retry
          pending.delete(key);
        });
    });
  }, [entries]);

  return iconCache;
}
