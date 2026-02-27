import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { FileEntry } from "../types";

export function useFileOperations() {
  // Staging area holding entries yanked with yy or Command+C, accumulates until pasted or cleared
  const [clipboard, setClipboard] = useState<FileEntry[]>([]);
  // Entry awaiting user confirmation before being sent to the trash
  const [pendingDelete, setPendingDelete] = useState<FileEntry | null>(null);

  // Add an entry to the staging area, ignoring duplicates by path
  const copySelected = (entry: FileEntry) => {
    setClipboard((prev) => {
      if (prev.some((e) => e.path === entry.path)) return prev; // deduplicate
      return [...prev, entry];
    });
  };

  const clearClipboard = () => setClipboard([]);

  const removeFromClipboard = (path: string) => {
    setClipboard((prev) => prev.filter((e) => e.path !== path));
  };

  // Show the confirm dialog by setting pendingDelete — actual trash move happens in executeDelete
  const confirmDelete = (entry: FileEntry) => {
    setPendingDelete(entry);
  };

  const cancelDelete = () => {
    setPendingDelete(null);
  };

  const executeDelete = async (
    path: string,
    onSuccess: () => void
  ): Promise<void> => {
    try {
      await invoke("move_to_trash", { path });
      setPendingDelete(null);
      onSuccess();
    } catch (err) {
      console.error("Failed to move to trash:", err);
    }
  };

  // Copy files sequentially to avoid name-conflict races in the Rust rename logic
  // (並列ではなく逐次にする理由: Rustのコンフリクト連番付けが並列実行で同じパスを二重確認するリスクがある)
  const pasteToDir = async (
    destDir: string,
    onSuccess: () => void
  ): Promise<void> => {
    if (clipboard.length === 0) return;
    try {
      for (const entry of clipboard) {
        await invoke("copy_file", { src: entry.path, destDir });
      }
      setClipboard([]); // clear after successful paste
      onSuccess();
    } catch (err) {
      console.error("Failed to paste file:", err);
      // Keep clipboard on error so the user can retry
    }
  };

  return {
    clipboard,
    pendingDelete,
    copySelected,
    clearClipboard,
    removeFromClipboard,
    confirmDelete,
    cancelDelete,
    executeDelete,
    pasteToDir,
  };
}
