import { useState, useCallback, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { FileEntry } from "../types";

// Fire-and-forget helper so callers don't need to handle the Promise
// (呼び出し元でPromise処理が不要なようfireAndForgetラッパーとして定義する)
function recordAccess(path: string): void {
  invoke("record_access", { path }).catch(console.error);
}

export function useFileState() {
  const [currentPath, setCurrentPath] = useState<string>("");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [parentEntries, setParentEntries] = useState<FileEntry[]>([]);
  const [parentSelectedIndex, setParentSelectedIndex] = useState(0);

  const loadDir = useCallback(async (path: string, focusName?: string) => {
    setIsLoading(true);
    try {
      const result = await invoke<FileEntry[]>("list_dir", { path });
      setEntries(result);
      // Best-effort: watch errors don't affect the already-correct listing.
      // (watchエラーはUIに影響しないのでbest-effortで呼ぶ)
      invoke("set_watch_dir", { path }).catch(console.error);
      // When going up, restore cursor to the directory we came from instead of top
      if (focusName) {
        const idx = result.findIndex((e) => e.name === focusName);
        setSelectedIndex(idx >= 0 ? idx : 0);
      } else {
        setSelectedIndex(0);
      }
    } catch (err) {
      console.error("Failed to list directory:", err);
      setEntries([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Sync the parent column whenever the active directory changes
  useEffect(() => {
    const parts = currentPath.split("/").filter(Boolean);
    const currentDirName = parts[parts.length - 1];
    const parentPath = parts.length > 0 ? "/" + parts.slice(0, -1).join("/") : null;

    // At root there is no parent, so clear the column
    if (!parentPath) {
      setParentEntries([]);
      setParentSelectedIndex(0);
      return;
    }

    invoke<FileEntry[]>("list_dir", { path: parentPath })
      .then((result) => {
        setParentEntries(result);
        // Normalize both sides to NFC before comparing: macOS APFS stores filenames in NFD
        // while paths constructed from hardcoded strings (e.g. Google Drive's "マイドライブ")
        // arrive as NFC, so a raw === comparison would silently fail and fall back to index 0.
        // (macOSはファイル名をNFDで保存するため、NFCパスと直接比較すると常に-1になる)
        const norm = (s: string) => s.normalize();
        const normalizedDirName = norm(currentDirName);
        const idx = result.findIndex((e) => norm(e.name) === normalizedDirName);
        setParentSelectedIndex(idx >= 0 ? idx : 0);
      })
      .catch(() => setParentEntries([]));
  }, [currentPath]);

  // Reload the directory when an external app modifies it.
  // The payload check prevents stale events from a previous directory's watcher
  // from triggering a reload of the new directory.
  // (外部アプリの変更を検知して再取得。payloadチェックで古いwatcherのイベントを除外する)
  useEffect(() => {
    if (!currentPath) return;

    let unlisten: (() => void) | undefined;

    listen<string>("dir-changed", (event) => {
      if (event.payload === currentPath) {
        void loadDir(currentPath, entries[selectedIndex]?.name);
      }
    }).then((fn) => {
      unlisten = fn;
    });

    return () => unlisten?.();
  }, [currentPath, loadDir, entries, selectedIndex]);

  // Start in the user's home directory instead of "/" for a friendlier default
  useEffect(() => {
    invoke<string>("get_home_dir")
      .then((home) => {
        setCurrentPath(home);
        return loadDir(home);
      })
      .catch(() => {
        setCurrentPath("/");
        void loadDir("/");
      });
  }, [loadDir]);

  const navigate = useCallback(
    (path: string, focusName?: string) => {
      // Fire-and-forget: frecency recording must not block navigation
      // (frecency記録でナビゲーションをブロックしないようfire-and-forgetで呼ぶ)
      recordAccess(path);
      setCurrentPath(path);
      void loadDir(path, focusName);
    },
    [loadDir]
  );

  const goUp = useCallback(() => {
    // Preserve the child directory name so the cursor can be restored to it after going up
    const parts = currentPath.split("/").filter(Boolean);
    const childName = parts.at(-1);
    const parent = parts.length > 0 ? "/" + parts.slice(0, -1).join("/") : "/";
    setCurrentPath(parent || "/");
    void loadDir(parent || "/", childName);
  }, [currentPath, loadDir]);

  const openSelected = useCallback(async (path: string) => {
    // Fire-and-forget: frecency recording must not block file opening
    // (frecency記録でファイルオープンをブロックしないようfire-and-forgetで呼ぶ)
    recordAccess(path);
    try {
      await invoke("open_file", { path });
    } catch (err) {
      console.error("Failed to open file:", err);
    }
  }, []);

  // Navigate to the file's parent directory and place the cursor on the file.
  // Used by the fuzzy finder so the user lands exactly on the selected entry.
  // (ファジーファインダーから選択した際に親ディレクトリへ移動してカーソルをファイルに合わせる)
  const jumpToFile = useCallback(
    (filePath: string) => {
      const parts = filePath.split("/").filter(Boolean);
      const fileName = parts.at(-1) ?? "";
      const parentPath = "/" + parts.slice(0, -1).join("/");
      recordAccess(filePath);
      setCurrentPath(parentPath);
      void loadDir(parentPath, fileName);
    },
    [loadDir]
  );

  return {
    currentPath,
    entries,
    selectedIndex,
    setSelectedIndex,
    navigate,
    goUp,
    openSelected,
    jumpToFile,
    isLoading,
    parentEntries,
    parentSelectedIndex,
  };
}
