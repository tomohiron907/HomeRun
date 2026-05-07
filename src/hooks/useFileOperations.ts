import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { FileEntry, StagingEntry } from "../types";

export type StagingAction =
  | { type: "copy"; path: string }
  | { type: "cut"; path: string }
  | { type: "paste" };

export function useFileOperations() {
  // Staging area accumulating entries yanked (copy) or cut, cleared after paste or Escape
  const [clipboard, setClipboard] = useState<StagingEntry[]>([]);
  // Entry awaiting user confirmation before being sent to the trash
  const [pendingDelete, setPendingDelete] = useState<FileEntry | null>(null);
  // Most recent staging action — drives entry-level animations in ColumnView & StagingArea
  // (直近のステージング操作を保持し、ColumnViewやStagingAreaのアニメーションを駆動する)
  const [lastAction, setLastAction] = useState<StagingAction | null>(null);

  // Add an entry to staging as a copy; ignore duplicate paths
  const copySelected = (entry: FileEntry) => {
    setClipboard((prev) => {
      if (prev.some((e) => e.entry.path === entry.path)) return prev; // deduplicate
      return [...prev, { entry, operation: "copy" }];
    });
    setLastAction({ type: "copy", path: entry.path });
  };

  // Add an entry to staging as a cut; ignore duplicate paths
  const cutSelected = (entry: FileEntry) => {
    setClipboard((prev) => {
      if (prev.some((e) => e.entry.path === entry.path)) return prev; // deduplicate
      return [...prev, { entry, operation: "cut" }];
    });
    setLastAction({ type: "cut", path: entry.path });
  };

  const clearClipboard = () => setClipboard([]);

  const removeFromClipboard = (path: string) => {
    setClipboard((prev) => prev.filter((e) => e.entry.path !== path));
  };

  const clearLastAction = () => setLastAction(null);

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
    onSuccess: (focusName?: string) => void
  ): Promise<void> => {
    if (clipboard.length === 0) return;
    setLastAction({ type: "paste" });
    try {
      let lastDestName: string | undefined;
      for (const { entry, operation } of clipboard) {
        const command = operation === "cut" ? "move_file" : "copy_file";
        const destPath = await invoke<string>(command, { src: entry.path, destDir });
        lastDestName = destPath.split("/").at(-1);
      }
      // Delay clipboard clear so the paste-out animation can play before items disappear
      // (ペーストアウトアニメーションが表示されてからアイテムを消すためにクリアを遅延する)
      setTimeout(() => {
        setClipboard([]); // clear after successful paste
        setLastAction(null);
        onSuccess(lastDestName);
      }, 350);
    } catch (err) {
      console.error("Failed to paste file:", err);
      setLastAction(null);
      // Keep clipboard on error so the user can retry
    }
  };

  return {
    clipboard,
    pendingDelete,
    lastAction,
    copySelected,
    cutSelected,
    clearClipboard,
    removeFromClipboard,
    clearLastAction,
    confirmDelete,
    cancelDelete,
    executeDelete,
    pasteToDir,
  };
}
