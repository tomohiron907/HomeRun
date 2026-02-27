import { useRef, useEffect, useState, useMemo, useCallback } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import ColumnView from "./components/ColumnView";
import Preview from "./components/Preview";
import ConfirmDialog from "./components/ConfirmDialog";
import StagingArea from "./components/StagingArea";
import FlyingClone from "./components/FlyingClone";
import FuzzyFinder from "./components/FuzzyFinder";
import FavoritesPopup from "./components/FavoritesPopup";
import type { FlyingItemData } from "./components/FlyingClone";
import { useFileState } from "./hooks/useFileState";
import { useKeybindings } from "./hooks/useKeybindings";
import { useFileIcons, cacheKeyFor } from "./hooks/useFileIcons";
import { useFileOperations } from "./hooks/useFileOperations";
import { useFuzzyFinder } from "./hooks/useFuzzyFinder";
import type { FuzzyResult } from "./hooks/useFuzzyFinder";
import { useFavoritesPopup } from "./hooks/useFavoritesPopup";
import type { FavoriteItem } from "./hooks/useFavoritesPopup";

interface OperationKeybindings {
  delete: string;
  copy: string;
  paste: string;
}

function App() {
  const columnViewRef = useRef<HTMLDivElement>(null);

  const {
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
  } = useFileState();

  const fuzzyFinder = useFuzzyFinder(currentPath);
  const favoritesPopup = useFavoritesPopup();

  const [pendingRename, setPendingRename] = useState<typeof entries[0] | null>(null);

  const handleFavoritesSelect = useCallback(
    (item: FavoriteItem) => {
      favoritesPopup.close();
      navigate(item.path);
    },
    [favoritesPopup, navigate]
  );

  const handleFuzzyConfirm = useCallback(
    (result: FuzzyResult) => {
      fuzzyFinder.close();
      if (result.is_dir) {
        navigate(result.path);
      } else {
        jumpToFile(result.path);
      }
    },
    [fuzzyFinder, navigate, jumpToFile]
  );

  const [jumpTargets, setJumpTargets] = useState<Record<string, string>>({});
  const [operationBindings, setOperationBindings] =
    useState<OperationKeybindings>({ delete: "dd", copy: "yy", paste: "p" });

  const {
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
  } = useFileOperations();

  // ── Flying clone state (フライングクローン管理) ──
  const [flyingItems, setFlyingItems] = useState<FlyingItemData[]>([]);
  const flyIdRef = useRef(0);

  const addFlyingItem = (
    entry: typeof entries[0],
    sourceRect: DOMRect,
    targetX: number,
    targetY: number
  ) => {
    const iconUrl = icons?.get(cacheKeyFor(entry));
    const id = flyIdRef.current++;
    setFlyingItems((prev) => [...prev, { id, entry, iconUrl, sourceRect, targetX, targetY }]);
  };

  const removeFlyingItem = (id: number) => {
    setFlyingItems((prev) => prev.filter((item) => item.id !== id));
  };

  // Calculate where the StagingArea is (or will appear) for the flying target
  // (フライング先のStagingArea位置を算出する。初回はまだDOM未生成のため推定値を使う)
  const getStagingTarget = (): { x: number; y: number } => {
    const stagingEl = document.querySelector("[data-staging-area]");
    if (stagingEl) {
      const rect = stagingEl.getBoundingClientRect();
      return { x: rect.left, y: rect.bottom - 30 };
    }
    // Staging area not mounted yet — predict its fixed position (bottom-4 right-4, w-64)
    return { x: window.innerWidth - 16 - 256, y: window.innerHeight - 16 - 80 };
  };

  // Calculate the column view center for paste target
  // (ペースト先としてカラムビュー中央の位置を算出する)
  const getColumnTarget = (): { x: number; y: number } => {
    const colEl = columnViewRef.current;
    if (colEl) {
      const rect = colEl.getBoundingClientRect();
      return { x: rect.left + rect.width / 2 - 80, y: rect.top + rect.height / 2 };
    }
    return { x: 200, y: window.innerHeight / 2 };
  };

  // Reload directory listing without changing path — used after delete/paste
  // (パスを変えずにディレクトリ一覧を再取得する — 削除・貼り付け後に使う)
  const reload = () => navigate(currentPath);

  const loadJumpTargets = () => {
    invoke<Record<string, string>>("get_jump_targets")
      .then(setJumpTargets)
      .catch(console.error);
  };

  const loadOperationBindings = () => {
    invoke<OperationKeybindings>("get_operation_keybindings")
      .then(setOperationBindings)
      .catch(console.error);
  };

  // Load targets and bindings on mount; reload on window-shown so config edits
  // take effect without restarting the app
  // (ウィンドウ表示のたびにリロードしてアプリ再起動なしでconfig変更を反映する)
  useEffect(() => {
    loadJumpTargets();
    loadOperationBindings();
  }, []);

  // Paths that are staged for cut — used by ColumnView and keybinding navigation
  // (カット操作でステージングされたパスの集合 — ColumnViewの非表示とj/kスキップに使用)
  const cutPaths = useMemo(
    () => new Set(clipboard.filter((s) => s.operation === "cut").map((s) => s.entry.path)),
    [clipboard]
  );

  useKeybindings({
    selectedIndex,
    entriesCount: entries.length,
    entries,
    setSelectedIndex,
    navigate: () => {
      const entry = entries[selectedIndex];
      if (!entry) return;
      if (entry.is_dir) navigate(entry.path);
      else openSelected(entry.path);
    },
    goUp,
    openSelected: () => {
      const entry = entries[selectedIndex];
      if (entry) openSelected(entry.path);
    },
    jumpTargets,
    jumpToDirectory: navigate,
    operationBindings,
    copySelected: () => {
      const entry = entries[selectedIndex];
      if (!entry) return;
      // Skip flying clone if entry is already in clipboard (deduplicate)
      // (重複エントリにはフライングクローンを生成しない)
      if (clipboard.some((e) => e.entry.path === entry.path)) return;

      const rowEl = columnViewRef.current?.children[selectedIndex] as HTMLElement | undefined;
      const rowRect = rowEl?.getBoundingClientRect();
      copySelected(entry);
      if (rowRect) {
        const target = getStagingTarget();
        addFlyingItem(entry, rowRect, target.x, target.y);
      }
    },
    cutSelected: () => {
      const entry = entries[selectedIndex];
      if (!entry) return;
      if (clipboard.some((e) => e.entry.path === entry.path)) return;

      const rowEl = columnViewRef.current?.children[selectedIndex] as HTMLElement | undefined;
      const rowRect = rowEl?.getBoundingClientRect();
      cutSelected(entry);
      if (rowRect) {
        const target = getStagingTarget();
        addFlyingItem(entry, rowRect, target.x, target.y);
      }

      // After the cut animation collapses the row, move cursor to the next visible entry
      // (カットアニメーションで行が折りたたまれた後、次の表示エントリにカーソルを移動する)
      setTimeout(() => {
        const allCutPaths = new Set([
          ...clipboard.filter((s) => s.operation === "cut").map((s) => s.entry.path),
          entry.path,
        ]);
        // Try below first, then above
        let next = -1;
        for (let i = selectedIndex + 1; i < entries.length; i++) {
          if (!allCutPaths.has(entries[i].path)) { next = i; break; }
        }
        if (next === -1) {
          for (let i = selectedIndex - 1; i >= 0; i--) {
            if (!allCutPaths.has(entries[i].path)) { next = i; break; }
          }
        }
        if (next !== -1) setSelectedIndex(next);
      }, 420);
    },
    deleteSelected: () => {
      const entry = entries[selectedIndex];
      if (entry) confirmDelete(entry);
    },
    pasteToDir: () => {
      if (clipboard.length === 0) return;

      // Capture staging item positions before paste clears them
      // (ペーストでクリアされる前にステージングアイテムの位置をキャプチャする)
      const stagingItems = document.querySelectorAll("[data-staging-item]");
      const colTarget = getColumnTarget();
      stagingItems.forEach((el, i) => {
        if (i < clipboard.length) {
          const rect = el.getBoundingClientRect();
          addFlyingItem(
            clipboard[i].entry,
            new DOMRect(rect.x, rect.y, rect.width, rect.height),
            colTarget.x,
            colTarget.y
          );
        }
      });

      pasteToDir(currentPath, reload);
    },
    clipboardCount: clipboard.length,
    clearClipboard,
    skipPaths: cutPaths,
    onOpenFuzzyFinder: fuzzyFinder.open,
    isFuzzyFinderOpen: fuzzyFinder.isOpen,
    onOpenFavoritesPopup: favoritesPopup.open,
    isFavoritesPopupOpen: favoritesPopup.isOpen,
    onStartRename: () => {
      const entry = entries[selectedIndex];
      if (entry) setPendingRename(entry);
    },
    isRenameOpen: pendingRename !== null,
  });

  // Focus the column view whenever the popup window is shown via the global shortcut,
  // so hjkl navigation is immediately active (ポップアップ表示時にカラムビューにフォーカスし、hjklナビゲーションをすぐ使えるようにする)
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen("window-shown", () => {
      columnViewRef.current?.focus();
      // Reload config entries so edits made while the window was hidden take effect immediately
      // (ウィンドウが非表示の間に編集した設定をウィンドウ表示時に即反映する)
      loadJumpTargets();
      loadOperationBindings();
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  // Combine both columns so icons are fetched for all visible entries in one pass
  const icons = useFileIcons([...parentEntries, ...entries]);

  const selectedEntry = entries[selectedIndex] ?? null;

  return (
    <div className={`flex flex-col h-screen bg-zinc-900/5 text-zinc-100 font-mono select-none rounded-xl overflow-hidden border ${import.meta.env.DEV ? "border-2 border-blue-300" : "border-white/40"}`}>
      <div className="flex flex-1 overflow-hidden">
        {/* Parent directory column — keyboard inactive, click navigates into that directory */}
        <ColumnView
          flexClass="flex-[3]"
          isActive={false}
          entries={parentEntries}
          selectedIndex={parentSelectedIndex}
          onSelect={() => { }}
          onNavigate={(entry) => { if (entry.is_dir) navigate(entry.path); }}
          isLoading={false}
          icons={icons}
        />
        {/* Active directory column */}
        <ColumnView
          ref={columnViewRef}
          flexClass="flex-[4]"
          entries={entries}
          selectedIndex={selectedIndex}
          onSelect={setSelectedIndex}
          onNavigate={(entry) => {
            if (entry.is_dir) navigate(entry.path);
            else openSelected(entry.path);
          }}
          isLoading={isLoading}
          icons={icons}
          lastAction={lastAction}
          onAnimationDone={clearLastAction}
          cutPaths={cutPaths}
          renamingPath={pendingRename?.path ?? null}
          onRenameConfirm={async (newName) => {
            await invoke("rename_file", { path: pendingRename!.path, newName });
            setPendingRename(null);
            reload();
          }}
          onRenameCancel={() => setPendingRename(null)}
        />
        <Preview entry={selectedEntry} className="flex-[3]" icons={icons} />
      </div>
      {pendingDelete && (
        <ConfirmDialog
          entry={pendingDelete}
          onConfirm={() =>
            executeDelete(pendingDelete.path, () => {
              reload();
              // Clamp index so the cursor doesn't go out of bounds after deletion
              // (削除後にインデックスが範囲外にならないようクランプする)
              setSelectedIndex(Math.max(0, selectedIndex - 1));
            })
          }
          onCancel={cancelDelete}
        />
      )}
      <StagingArea
        clipboard={clipboard}
        onClear={clearClipboard}
        onRemove={removeFromClipboard}
        icons={icons}
        lastAction={lastAction}
      />
      <FlyingClone items={flyingItems} onComplete={removeFlyingItem} />
      <FuzzyFinder
        isOpen={fuzzyFinder.isOpen}
        query={fuzzyFinder.query}
        results={fuzzyFinder.results}
        selectedIndex={fuzzyFinder.selectedIndex}
        isIndexing={fuzzyFinder.isIndexing}
        onQueryChange={fuzzyFinder.setQuery}
        onMoveUp={fuzzyFinder.moveUp}
        onMoveDown={() => fuzzyFinder.moveDown(fuzzyFinder.results.length)}
        onConfirm={handleFuzzyConfirm}
        onClose={fuzzyFinder.close}
      />
      <FavoritesPopup
        isOpen={favoritesPopup.isOpen}
        favorites={favoritesPopup.favorites}
        selectedIndex={favoritesPopup.selectedIndex}
        onSelect={handleFavoritesSelect}
        onClose={favoritesPopup.close}
        onMoveUp={favoritesPopup.moveUp}
        onMoveDown={() => favoritesPopup.moveDown(favoritesPopup.favorites.length)}
        onEject={favoritesPopup.eject}
      />
    </div>
  );
}

export default App;
