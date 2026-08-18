import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isPreviewable } from "./useFilePreview";
import type { FileEntry } from "../types";

// Attempt a text read for anything the image/PDF preview does not already handle.
// An extension whitelist would miss extensionless files (LICENSE, Makefile), dotfiles
// (FileEntry.extension is "" for both) and unknown types like .conf/.lock, so instead
// the backend sniffs for binary content and the .catch below shows "No preview available".
// (拡張子ホワイトリストでは拡張子なしファイルやドットファイルを取りこぼすため、
//  画像/PDF以外は一律テキストとして試し、バイナリ判定はRust側に任せる)
function isTextCandidate(entry: FileEntry): boolean {
  return !entry.is_dir && !isPreviewable(entry);
}

export function useTextFileContent(entry: FileEntry | null, enabled: boolean): string | null {
  const [content, setContent] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !entry || !isTextCandidate(entry)) {
      setContent(null);
      return;
    }

    // cancelled flag prevents a stale response from overwriting a newer selection
    // (素早く切り替えた際に古いレスポンスが新しい選択を上書きしないようキャンセルフラグを使う)
    let cancelled = false;

    invoke<string>("read_text_file", { path: entry.path })
      .then((text) => {
        if (!cancelled) setContent(text);
      })
      .catch(() => {
        if (!cancelled) setContent(null);
      });

    return () => {
      cancelled = true;
    };
  }, [entry?.path, enabled]);

  return content;
}
