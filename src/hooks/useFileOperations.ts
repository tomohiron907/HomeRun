import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { FileEntry, StagingEntry } from "../types";

export function useFileOperations() {
  // Staging area accumulating entries yanked (copy) or cut, cleared after paste or Escape
  const [clipboard, setClipboard] = useState<StagingEntry[]>([]);
  // Entry awaiting user confirmation before being sent to the trash
  const [pendingDelete, setPendingDelete] = useState<FileEntry | null>(null);

  // Add an entry to staging as a copy; ignore duplicate paths
  const copySelected = (entry: FileEntry) => {
    setClipboard((prev) => {
      if (prev.some((e) => e.entry.path === entry.path)) return prev; // deduplicate
      return [...prev, { entry, operation: "copy" }];
    });
  };

  // Add an entry to staging as a cut; ignore duplicate paths
  const cutSelected = (entry: FileEntry) => {
    setClipboard((prev) => {
      if (prev.some((e) => e.entry.path === entry.path)) return prev; // deduplicate
      return [...prev, { entry, operation: "cut" }];
    });
  };

  const clearClipboard = () => setClipboard([]);

  const removeFromClipboard = (path: string) => {
    setClipboard((prev) => prev.filter((e) => e.entry.path !== path));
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

  // Process entries sequentially to avoid Finder-style rename races on the Rust side
  // (逐次処理にしてRust側の連番リネームが並列実行で競合するのを防ぐ)
  const pasteToDir = async (
    destDir: string,
    onSuccess: () => void
  ): Promise<void> => {
    if (clipboard.length === 0) return;
    try {
      for (const { entry, operation } of clipboard) {
        const command = operation === "cut" ? "move_file" : "copy_file";
        await invoke(command, { src: entry.path, destDir });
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
    cutSelected,
    clearClipboard,
    removeFromClipboard,
    confirmDelete,
    cancelDelete,
    executeDelete,
    pasteToDir,
  };
}
