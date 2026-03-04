import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { FileEntry } from "../types";

// Keyed by "path@size" so the same file cached at 300px doesn't overwrite the 1600px entry
// (同一ファイルでもサイズが異なるキャッシュエントリを区別するためサイズをキーに含める)
const previewCache = new Map<string, string | null>();

const PREVIEWABLE = new Set([
  "jpg", "jpeg", "png", "gif", "webp", "bmp",
  "tiff", "tif", "heic", "heif", "ico", "pdf",
]);

function isPreviewable(entry: FileEntry): boolean {
  return !entry.is_dir && PREVIEWABLE.has(entry.extension.toLowerCase());
}

export function useFilePreview(entry: FileEntry | null, maxSize: number = 300): string | null {
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!entry || !isPreviewable(entry)) {
      setPreview(null);
      return;
    }

    const { path } = entry;
    const cacheKey = `${path}@${maxSize}`;

    if (previewCache.has(cacheKey)) {
      setPreview(previewCache.get(cacheKey) ?? null);
      return;
    }

    // cancelled flag prevents a stale response from overwriting a newer selection
    // (素早く切り替えた際に古いレスポンスが新しい選択を上書きしないようキャンセルフラグを使う)
    let cancelled = false;

    invoke<string>("get_file_thumbnail", { path, size: maxSize })
      .then((url) => {
        previewCache.set(cacheKey, url);
        if (!cancelled) setPreview(url);
      })
      .catch(() => {
        previewCache.set(cacheKey, null);
        if (!cancelled) setPreview(null);
      });

    return () => {
      cancelled = true;
    };
  }, [entry?.path, maxSize]);

  return preview;
}
