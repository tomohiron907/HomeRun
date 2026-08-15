import { useState, useEffect, useRef } from "react";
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

// Each thumbnail costs an NSImage decode → PNG encode → base64 → IPC round trip, so firing
// them all at once saturates the Tauri command pool and stalls navigation IPC behind it.
// 6 keeps the pipeline busy while leaving room for list_dir/get_file_icon.
// (サムネイル1件ごとにデコード+エンコード+IPCが走るため、無制限に発火するとコマンドプールを
//  埋め尽くしてナビゲーションのIPCまで詰まる。6は他コマンド用の余地を残しつつ帯域を使い切る値)
const MAX_CONCURRENT_THUMBNAILS = 6;

type ThumbnailTask = { key: string; path: string; size: number };

let inFlight = 0;

// Wanted-but-not-yet-started tasks, per consumer. Keyed by instance so a remount (or a
// second grid) can't clobber another's queue, and so unmounting drops its backlog.
// (未着手タスクを購読者ごとに保持する。インスタンスキーにより再マウント時の取り違えを防ぎ、
//  アンマウント時はその購読者ぶんのバックログだけを破棄できる)
const wantedByConsumer = new Map<symbol, ThumbnailTask[]>();

// Notified when any thumbnail resolves so consumers can re-read the cache
// (サムネイル解決時に購読者へ通知し、キャッシュを読み直させる)
const thumbnailSubscribers = new Set<() => void>();

function startThumbnail(task: ThumbnailTask) {
  inFlight++;
  pendingPreviews.add(task.key);
  invoke<string>("get_file_thumbnail", { path: task.path, size: task.size })
    .then((url) => previewCache.set(task.key, url))
    // Cache the failure too: without it the entry stays uncached and gets re-queued on
    // every scroll (失敗もキャッシュしないとスクロールのたびに再キューされ続ける)
    .catch(() => previewCache.set(task.key, null))
    .finally(() => {
      pendingPreviews.delete(task.key);
      inFlight--;
      thumbnailSubscribers.forEach((fn) => fn());
      pumpThumbnails();
    });
}

function pumpThumbnails() {
  for (const tasks of wantedByConsumer.values()) {
    while (inFlight < MAX_CONCURRENT_THUMBNAILS) {
      const task = tasks.shift();
      if (!task) break;
      // Re-check: the key may have been resolved by another consumer while queued
      // (キュー滞留中に他の購読者が解決済みにした可能性があるため再確認する)
      if (previewCache.has(task.key) || pendingPreviews.has(task.key)) continue;
      startThumbnail(task);
    }
    if (inFlight >= MAX_CONCURRENT_THUMBNAILS) return;
  }
}

/// Fetch thumbnails for a list of entries and return a path→url Map.
/// Uses the same cache as useFilePreview so entries already loaded there are instant.
///
/// `entries` is expected to be the *currently visible* slice, not the whole directory:
/// each call replaces this consumer's queue, so entries scrolled out of view before their
/// turn came up are simply dropped. Already-started calls can't be recalled, but the
/// concurrency cap bounds how long a stale batch can delay the visible one.
/// (`entries` にはディレクトリ全件ではなく可視範囲のみを渡す想定。呼び出しごとにキューを
///  総入れ替えするため、着手前に画面外へ出たものは破棄される。着手済みは取り消せないが、
///  同時実行数の上限により古いバッチが可視ぶんを待たせる時間は有界になる)
export function useBatchFilePreview(entries: FileEntry[], maxSize: number = 160): Map<string, string> {
  const [, bump] = useState(0);

  const consumerIdRef = useRef<symbol | null>(null);
  if (consumerIdRef.current === null) consumerIdRef.current = Symbol("thumbnail-batch");
  const consumerId = consumerIdRef.current;

  useEffect(() => {
    const onResolved = () => bump((n) => n + 1);
    thumbnailSubscribers.add(onResolved);
    return () => {
      thumbnailSubscribers.delete(onResolved);
      wantedByConsumer.delete(consumerId);
    };
  }, [consumerId]);

  useEffect(() => {
    const tasks: ThumbnailTask[] = [];
    for (const entry of entries) {
      if (!isPreviewable(entry)) continue;
      const key = `${entry.path}@${maxSize}`;
      if (previewCache.has(key) || pendingPreviews.has(key)) continue;
      tasks.push({ key, path: entry.path, size: maxSize });
    }
    wantedByConsumer.set(consumerId, tasks);
    pumpThumbnails();
  }, [entries, maxSize, consumerId]);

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
