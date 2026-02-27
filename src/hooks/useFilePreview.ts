import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { FileEntry } from "../types";

// Keyed by full path because two files with the same extension can have different content
// (同じ拡張子でも内容が異なるためアイコンキャッシュと違いフルパスをキーにする)
const previewCache = new Map<string, string | null>();

const PREVIEWABLE = new Set([
  "jpg", "jpeg", "png", "gif", "webp", "bmp",
  "tiff", "tif", "heic", "heif", "ico", "pdf",
]);

function isPreviewable(entry: FileEntry): boolean {
  return !entry.is_dir && PREVIEWABLE.has(entry.extension.toLowerCase());
}

export function useFilePreview(entry: FileEntry | null): string | null {
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!entry || !isPreviewable(entry)) {
      setPreview(null);
      return;
    }

    const { path } = entry;

    if (previewCache.has(path)) {
      setPreview(previewCache.get(path) ?? null);
      return;
    }

    // cancelled flag prevents a stale response from overwriting a newer selection
    // (素早く切り替えた際に古いレスポンスが新しい選択を上書きしないようキャンセルフラグを使う)
    let cancelled = false;

    invoke<string>("get_file_thumbnail", { path })
      .then((url) => {
        previewCache.set(path, url);
        if (!cancelled) setPreview(url);
      })
      .catch(() => {
        previewCache.set(path, null);
        if (!cancelled) setPreview(null);
      });

    return () => {
      cancelled = true;
    };
  }, [entry?.path]);

  return preview;
}
