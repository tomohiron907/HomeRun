import { useState, useCallback, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { FileEntry, SortOverride } from "../types";
import { normalizePath, parentOf } from "../utils/path";

// Fire-and-forget helper so callers don't need to handle the Promise
// (呼び出し元でPromise処理が不要なようfireAndForgetラッパーとして定義する)
function recordAccess(path: string): void {
  invoke("record_access", { path }).catch(console.error);
}


// Loads faster than this never show "Loading…" (これより速い読み込みでは「Loading…」を出さない)
const SLOW_LOAD_MS = 200;
const PARENT_WAIT_MS = 50;

interface ParentColumn {
  entries: FileEntry[];
  selectedIndex: number;
}

async function listParent(path: string, sort: SortOverride | null): Promise<ParentColumn> {
  const parentPath = parentOf(path);
  // At root there is no parent, so clear the column
  if (parentPath === null) return { entries: [], selectedIndex: 0 };
  try {
    const entries = await invoke<FileEntry[]>("list_dir", { path: parentPath, sort });
    // Normalize both sides to NFC before comparing: macOS APFS stores filenames in NFD
    // while paths constructed from hardcoded strings (e.g. Google Drive's "マイドライブ")
    // arrive as NFC, so a raw === comparison would silently fail and fall back to index 0.
    // (macOSはファイル名をNFDで保存するため、NFCパスと直接比較すると常に-1になる)
    const name = path.slice(path.lastIndexOf("/") + 1).normalize();
    const idx = entries.findIndex((e) => e.name.normalize() === name);
    return { entries, selectedIndex: Math.max(idx, 0) };
  } catch {
    return { entries: [], selectedIndex: 0 };
  }
}

export function useFileState() {
  const [currentPath, setCurrentPath] = useState<string>("");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [parentEntries, setParentEntries] = useState<FileEntry[]>([]);
  const [parentSelectedIndex, setParentSelectedIndex] = useState(0);

  // Kept in memory only: the config file stays the default and quitting restores it.
  // The ref lets loadDir read the latest value without changing identity, which would
  // otherwise re-run the startup effect and jump back to home.
  // (設定ファイルを既定のまま保つためメモリ上だけに持つ。loadDirの参照が変わると起動時の
  //  effectが再実行されホームに戻ってしまうため、最新値はrefから読む)
  const [sortOverrides, setSortOverrides] = useState<ReadonlyMap<string, SortOverride>>(new Map());
  const sortOverridesRef = useRef(sortOverrides);

  // What the columns are showing, as opposed to currentPath, which changes at the key press
  // (currentPathはキーを押した時点で変わるため、実際に表示中のパスは別に持つ)
  const [listedPath, setListedPath] = useState("");
  const [parentListedPath, setParentListedPath] = useState("");
  const parentShownForRef = useRef<string | null>(null);
  const loadSeqRef = useRef(0);
  const loadTargetRef = useRef("");

  const loadDir = useCallback(async (path: string, focusName?: string) => {
    const seq = ++loadSeqRef.current;
    const key = normalizePath(path);
    loadTargetRef.current = key;

    // Keep showing the old list until the new one arrives: blanking it for the few
    // milliseconds a normal folder takes is what made every move look like a cut
    // (通常のフォルダは数msで読めるため、その間は前の一覧を残す。一瞬消えると動きが途切れて見える)
    const slowTimer = setTimeout(() => setIsLoading(true), SLOW_LOAD_MS);

    // The parent stays the same on a reload, so it is only fetched when the directory changes
    // (同じディレクトリの再読み込みでは親は変わらないため、移動時だけ取得する)
    let parentShown = false;
    const showParent = (parent: ParentColumn) => {
      if (parentShown || loadTargetRef.current !== key) return;
      parentShown = true;
      parentShownForRef.current = key;
      setParentListedPath(parentOf(key) ?? "");
      setParentEntries(parent.entries);
      setParentSelectedIndex(parent.selectedIndex);
    };
    const parentLoad =
      parentShownForRef.current === key
        ? null
        : listParent(key, sortOverridesRef.current.get(parentOf(key) ?? "") ?? null);

    try {
      let result: FileEntry[] = [];
      let failed = false;
      try {
        result = await invoke<FileEntry[]>("list_dir", {
          path,
          sort: sortOverridesRef.current.get(key) ?? null,
        });
      } catch (err) {
        console.error("Failed to list directory:", err);
        failed = true;
      }

      // Both columns have to change in the same frame to slide as one, but a slow parent
      // (e.g. a cloud drive) must not hold up the list
      // (2つの列を一体で動かすため同じフレームで切り替える。ただし親が遅い場合は待たない)
      const parent = parentLoad
        ? await Promise.race([
            parentLoad,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), PARENT_WAIT_MS)),
          ])
        : null;

      // A newer move overtook this one (より新しい移動に追い越された結果は捨てる)
      if (seq !== loadSeqRef.current) return;

      setListedPath(key);
      setEntries(result);
      if (parent) showParent(parent);
      else void parentLoad?.then(showParent);
      if (failed) return;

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
    } finally {
      clearTimeout(slowTimer);
      if (seq === loadSeqRef.current) setIsLoading(false);
    }
  }, []);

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

  // null returns the directory to the order set in config.toml
  // (nullを渡すとconfig.tomlの並び順に戻る)
  const changeSort = useCallback(
    (sort: SortOverride | null) => {
      const next = new Map(sortOverridesRef.current);
      if (sort) next.set(normalizePath(currentPath), sort);
      else next.delete(normalizePath(currentPath));
      sortOverridesRef.current = next;
      setSortOverrides(next);
      // A new order is chosen to see what comes first, so start at the top; going back
      // to the usual order keeps the item that was found
      // (並べ替えは先頭を見るための操作なのでカーソルを先頭へ。元に戻すときは見つけた項目を保つ)
      void loadDir(currentPath, sort ? undefined : entries[selectedIndex]?.name);
    },
    [currentPath, loadDir, entries, selectedIndex]
  );

  // Favorites move to the top of the list, so the cursor has to follow the item by name
  // (お気に入りは先頭に移動するため、カーソルは名前で項目を追う)
  const refresh = useCallback(
    (focusName: string) => loadDir(currentPath, focusName),
    [currentPath, loadDir]
  );

  return {
    currentPath,
    refresh,
    sortOverride: sortOverrides.get(normalizePath(currentPath)) ?? null,
    changeSort,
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
    listedPath,
    parentListedPath,
  };
}
