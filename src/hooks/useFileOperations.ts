import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { FileEntry } from "../types";

export function useFileOperations() {
  // Path of the file/directory most recently yanked with yy or Command+C
  const [clipboard, setClipboard] = useState<string | null>(null);
  // Entry awaiting user confirmation before being sent to the trash
  const [pendingDelete, setPendingDelete] = useState<FileEntry | null>(null);

  const copySelected = (path: string) => {
    setClipboard(path);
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

  const pasteToDir = async (
    destDir: string,
    onSuccess: () => void
  ): Promise<void> => {
    if (!clipboard) return;
    try {
      await invoke("copy_file", { src: clipboard, destDir });
      onSuccess();
    } catch (err) {
      console.error("Failed to paste file:", err);
    }
  };

  return {
    clipboard,
    pendingDelete,
    copySelected,
    confirmDelete,
    cancelDelete,
    executeDelete,
    pasteToDir,
  };
}
