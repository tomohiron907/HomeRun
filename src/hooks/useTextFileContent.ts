import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { FileEntry } from "../types";

const TEXT_EXTENSIONS = new Set([
  "txt", "md", "rs", "ts", "tsx", "js", "jsx", "py", "toml", "json",
  "yaml", "yml", "html", "css", "sh", "zsh", "bash", "rb", "go",
  "java", "c", "cpp", "h", "swift", "xml", "csv", "log",
]);

function isTextFile(entry: FileEntry): boolean {
  return !entry.is_dir && TEXT_EXTENSIONS.has(entry.extension.toLowerCase());
}

export function useTextFileContent(entry: FileEntry | null, enabled: boolean): string | null {
  const [content, setContent] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !entry || !isTextFile(entry)) {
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
