import { useState, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { FileEntry, StagingEntry } from "../types";

type ProgressEntry = { done: number; total: number };
type ConflictMode = "overwrite" | "number" | "cancel";

export type StagingAction =
  | { type: "copy"; paths: string[] }
  | { type: "cut"; paths: string[] }
  | { type: "paste" };

export function useFileOperations() {
  // Staging area accumulating entries yanked (copy) or cut, cleared after paste or Escape
  const [clipboard, setClipboard] = useState<StagingEntry[]>([]);
  // Entries awaiting user confirmation before being sent to the trash
  const [pendingDelete, setPendingDelete] = useState<FileEntry[] | null>(null);
  const isDeletingRef = useRef(false);
  // Most recent staging action — drives entry-level animations in ColumnView & StagingArea
  // (直近のステージング操作を保持し、ColumnViewやStagingAreaのアニメーションを駆動する)
  const [lastAction, setLastAction] = useState<StagingAction | null>(null);
  // Per-source-path paste progress; cleared when clipboard is cleared after paste
  // (ペースト進捗をソースパスごとに保持し、クリップボードクリア時に破棄する)
  const [pasteProgress, setPasteProgress] = useState<Map<string, ProgressEntry>>(new Map());
  // Names of conflicting items shown in the ConflictDialog; null = dialog closed
  const [conflictNames, setConflictNames] = useState<string[] | null>(null);
  // Stored in ref to avoid stale closure when dialog state changes
  // (ダイアログの状態変化時にクロージャが古くならないようrefに保持する)
  const conflictResolveRef = useRef<((mode: ConflictMode) => void) | null>(null);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<{ src: string; bytes_done: number; total_bytes: number }>(
      "paste-progress",
      ({ payload }) => {
        setPasteProgress((prev) =>
          new Map(prev).set(payload.src, { done: payload.bytes_done, total: payload.total_bytes })
        );
      }
    ).then((fn) => { unlisten = fn; });
    return () => unlisten?.();
  }, []);

  const stage = (targets: FileEntry[], operation: StagingEntry["operation"]) => {
    setClipboard((prev) => {
      const staged = new Set(prev.map((e) => e.entry.path));
      return [
        ...prev,
        ...targets.filter((t) => !staged.has(t.path)).map((entry) => ({ entry, operation })),
      ];
    });
    setLastAction({ type: operation, paths: targets.map((t) => t.path) });
  };

  const clearClipboard = () => setClipboard([]);

  const removeFromClipboard = (path: string) => {
    setClipboard((prev) => prev.filter((e) => e.entry.path !== path));
  };

  const clearLastAction = () => setLastAction(null);

  const resolveConflict = (mode: ConflictMode) => {
    conflictResolveRef.current?.(mode);
    conflictResolveRef.current = null;
    setConflictNames(null);
  };

  // Show the confirm dialog by setting pendingDelete — actual trash move happens in executeDelete
  const confirmDelete = (targets: FileEntry[]) => {
    setPendingDelete(targets);
  };

  const cancelDelete = () => {
    setPendingDelete(null);
  };

  const executeDelete = async (
    paths: string[],
    onDone: (error?: string) => void
  ): Promise<void> => {
    // The dialog stays up while Finder works, and a second Enter must not send the request again
    // (Finderの処理中もダイアログは残るため、Enterの連打で二重に実行されるのを防ぐ)
    if (isDeletingRef.current) return;
    isDeletingRef.current = true;
    try {
      await invoke("move_to_trash", { paths });
      onDone();
    } catch (err) {
      console.error("Failed to move to trash:", err);
      onDone(String(err));
    } finally {
      isDeletingRef.current = false;
      setPendingDelete(null);
    }
  };

  // Process entries sequentially to avoid rename races on the Rust side
  // (逐次処理にしてRust側の連番リネームが並列実行で競合するのを防ぐ)
  const pasteToDir = async (
    destDir: string,
    onSuccess: (focusName?: string) => void
  ): Promise<void> => {
    if (clipboard.length === 0) return;

    // Check for name conflicts before starting the paste
    // (ペースト開始前に競合を確認し、ユーザーに選択させる)
    const srcs = clipboard.map(({ entry }) => entry.path);
    const conflicts = await invoke<string[]>("check_paste_conflicts", { srcs, destDir });

    let conflictMode: ConflictMode = "number";
    if (conflicts.length > 0) {
      conflictMode = await new Promise<ConflictMode>((resolve) => {
        conflictResolveRef.current = resolve;
        setConflictNames(conflicts);
      });
      if (conflictMode === "cancel") return;
    }

    setLastAction({ type: "paste" });
    // Pre-initialise progress so bars appear immediately when paste starts
    // (ペースト開始時にバーがすぐ表示されるよう各エントリを事前に初期化する)
    setPasteProgress(new Map(clipboard.map(({ entry }) => [entry.path, { done: 0, total: 0 }])));
    try {
      let lastDestName: string | undefined;
      for (const { entry, operation } of clipboard) {
        const command = operation === "cut" ? "move_file" : "copy_file";
        const destPath = await invoke<string>(command, { src: entry.path, destDir, conflictMode });
        lastDestName = destPath.split("/").at(-1);
      }
      // Delay clipboard clear so the paste-out animation can play before items disappear
      // (ペーストアウトアニメーションが表示されてからアイテムを消すためにクリアを遅延する)
      setTimeout(() => {
        setClipboard([]); // clear after successful paste
        setLastAction(null);
        setPasteProgress(new Map());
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
    pasteProgress,
    conflictNames,
    stage,
    clearClipboard,
    removeFromClipboard,
    clearLastAction,
    resolveConflict,
    confirmDelete,
    cancelDelete,
    executeDelete,
    pasteToDir,
  };
}
