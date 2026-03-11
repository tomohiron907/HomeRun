import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { FileEntry } from "../types";

// Keyed by "path@size" so the same file cached at 300px doesn't overwrite the 1600px entry
// (同一ファイルでもサイズが異なるキャッシュエントリを区別するためサイズをキーに含める)
const previewCache = new Map<string, string | null>();

// Tracks in-flight IPC calls to avoid duplicate requests for the same key
// (同一キーへの重複IPCリクエストを防ぐためフライト中の呼び出しを追跡する)
const pendingPreviews = new Set<string>();

const PREVIEWABLE = new Set([
  "jpg", "jpeg", "png", "gif", "webp", "bmp",
  "tiff", "tif", "heic", "heif", "ico", "pdf", "svg",
]);

export function isPreviewable(entry: FileEntry): boolean {
  return !entry.is_dir && PREVIEWABLE.has(entry.extension.toLowerCase());
}

/// Fetch thumbnails for a list of entries and return a path→url Map.
/// Uses the same cache as useFilePreview so entries already loaded there are instant.
/// Fires requests only for previewable files not yet in cache, using a pending set to
/// deduplicate concurrent requests within the same render cycle.
/// (useFilePreviewと同じキャッシュを共有するため既ロード済みエントリは即返る。
///  同一レンダーサイクルの重複リクエストはpending setで排除する)
export function useBatchFilePreview(entries: FileEntry[], maxSize: number = 160): Map<string, string> {
  const [, bump] = useState(0);

  useEffect(() => {
    const toFetch = entries.filter((e) => {
      if (!isPreviewable(e)) return false;
      const key = `${e.path}@${maxSize}`;
      return !previewCache.has(key) && !pendingPreviews.has(key);
    });

    if (toFetch.length === 0) return;

    toFetch.forEach((entry) => {
      const key = `${entry.path}@${maxSize}`;
      pendingPreviews.add(key);
      invoke<string>("get_file_thumbnail", { path: entry.path, size: maxSize })
        .then((url) => {
          previewCache.set(key, url);
          pendingPreviews.delete(key);
          bump((n) => n + 1);
        })
        .catch(() => {
          previewCache.set(key, null);
          pendingPreviews.delete(key);
        });
    });
  }, [entries, maxSize]);

  // Build result map directly from cache on each render; bump() ensures freshness
  // (bump()で再レンダーを起こしキャッシュから直接結果を組み立てることでstateの二重管理を避ける)
  const result = new Map<string, string>();
  for (const entry of entries) {
    if (!isPreviewable(entry)) continue;
    const cached = previewCache.get(`${entry.path}@${maxSize}`);
    if (cached) result.set(entry.path, cached);
  }
  return result;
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
