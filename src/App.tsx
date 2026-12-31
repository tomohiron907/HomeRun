import { useRef, useEffect, useState, useMemo, useCallback } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import ColumnView from "./components/ColumnView";
import GridView from "./components/GridView";
import Preview from "./components/Preview";
import ConfirmDialog from "./components/ConfirmDialog";
import ConflictDialog from "./components/ConflictDialog";
import StagingArea from "./components/StagingArea";
import FlyingClone from "./components/FlyingClone";
import FuzzyFinder from "./components/FuzzyFinder";
import InlineSearchBar from "./components/InlineSearchBar";
import FavoritesPopup from "./components/FavoritesPopup";
import HistoryPopup from "./components/HistoryPopup";
import ContextMenu from "./components/ContextMenu";
import OpenWithMenu from "./components/OpenWithMenu";
import ActionsMenu from "./components/ActionsMenu";
import FolderColorMenu from "./components/FolderColorMenu";
import JumpKeyMenu from "./components/JumpKeyMenu";
import SortMenu, { sortLabel } from "./components/SortMenu";
import UpdatePrompt from "./components/UpdatePrompt";
import OnboardingGuide from "./components/OnboardingGuide";
import type { FlyingItemData } from "./components/FlyingClone";
import { useFileState } from "./hooks/useFileState";
import { useKeybindings } from "./hooks/useKeybindings";
import { useFileIcons, cacheKeyFor } from "./hooks/useFileIcons";
import { useFileOperations } from "./hooks/useFileOperations";
import { useFuzzyFinder } from "./hooks/useFuzzyFinder";
import { useInlineSearch } from "./hooks/useInlineSearch";
import type { FuzzyResult } from "./hooks/useFuzzyFinder";
import { useMultiSelect } from "./hooks/useMultiSelect";
import { useFavoritesPopup } from "./hooks/useFavoritesPopup";
import type { FavoriteItem } from "./hooks/useFavoritesPopup";
import { useHistoryPopup } from "./hooks/useHistoryPopup";
import type { HistoryEntry } from "./hooks/useHistoryPopup";
import { useContextMenu } from "./hooks/useContextMenu";
import { useUpdater } from "./hooks/useUpdater";
import { useColumnSlide } from "./hooks/useColumnSlide";
import { useOnboarding } from "./hooks/useOnboarding";

interface OperationKeybindings {
  delete: string;
  copy: string;
  cut: string;
  paste: string;
  quick_look: string;
  rename: string;
  favorites: string;
  context_menu: string;
  new_folder: string;
  new_file: string;
  history: string;
  copy_path: string;
  grid_mode_toggle: string;
  fuzzy_finder: string;
  inline_search: string;
  open_in_terminal: string;
  actions: string;
  airdrop: string;
  toggle_select: string;
  settings: string;
}

// The entry to put the cursor on once some have left the list: the one that moves up into the
// gap, or the one above when nothing follows. Returns the cursor itself if it stays.
// (一覧から項目が消えた後のカーソル位置。詰めて上がってくる項目、なければ直前の項目)
function nearestVisibleIndex(entries: { path: string }[], from: number, gone: ReadonlySet<string>): number {
  for (let i = from; i < entries.length; i++) if (!gone.has(entries[i].path)) return i;
  for (let i = from - 1; i >= 0; i--) if (!gone.has(entries[i].path)) return i;
  return -1;
}

function App() {
  const columnViewRef = useRef<HTMLDivElement>(null);
  // Remember whether the user entered preview mode from grid mode so we can restore it on exit
  // (プレビューモード終了時にグリッドモードに戻すため、グリッドモードから入ったかを記憶する)
  const previewEnteredFromGridRef = useRef(false);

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
    listedPath,
    parentListedPath,
    sortOverride,
    changeSort,
    refresh,
  } = useFileState();

  const fuzzyFinder = useFuzzyFinder(currentPath);
  const inlineSearch = useInlineSearch(entries, selectedIndex, setSelectedIndex);
  const favoritesPopup = useFavoritesPopup();
  const historyPopup = useHistoryPopup();
  const contextMenu = useContextMenu();
  const updater = useUpdater();
  const onboarding = useOnboarding();

  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [isGridMode, setIsGridMode] = useState(false);
  const [gridColumnCount, setGridColumnCount] = useState(5);

  const togglePreviewMode = useCallback(async () => {
    if (isPreviewMode) {
      setIsPreviewMode(false);
      await invoke("exit_preview_window");
      // Restore grid mode if we entered preview from it
      // (グリッドモードから入ってきた場合はプレビュー終了時にグリッドモードに戻す)
      if (previewEnteredFromGridRef.current) {
        previewEnteredFromGridRef.current = false;
        setIsGridMode(true);
      }
    } else {
      const entry = entries[selectedIndex];
      // Only enter preview mode for files — directories don't have a useful inline preview
      // (ディレクトリには意味のあるインラインプレビューがないためファイルのみ対象にする)
      if (entry && !entry.is_dir) {
        // Exit grid mode first so the normal column+preview layout renders correctly.
        // Grid mode no longer resizes the window, so enter_preview_window handles the resize.
        // (グリッドモードはウィンドウをリサイズしないため、enter_preview_windowがリサイズを担う)
        previewEnteredFromGridRef.current = isGridMode;
        if (isGridMode) setIsGridMode(false);
        setIsPreviewMode(true);
        await invoke("enter_preview_window");
      }
    }
  }, [isPreviewMode, isGridMode, entries, selectedIndex]);

  const toggleGridMode = useCallback(() => {
    setIsGridMode((prev) => !prev);
  }, []);

  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);
  const closeSortMenu = useCallback(() => setIsSortMenuOpen(false), []);

  const [isFolderColorMenuOpen, setIsFolderColorMenuOpen] = useState(false);
  const closeFolderColorMenu = useCallback(() => setIsFolderColorMenuOpen(false), []);

  const [isJumpKeyMenuOpen, setIsJumpKeyMenuOpen] = useState(false);
  const closeJumpKeyMenu = useCallback(() => setIsJumpKeyMenuOpen(false), []);

  const [pendingRename, setPendingRename] = useState<typeof entries[0] | null>(null);
  const [pendingNew, setPendingNew] = useState<"folder" | "file" | null>(null);

  const [openWithMenu, setOpenWithMenu] = useState<{
    isOpen: boolean;
    position: { x: number; y: number } | null;
    filePath: string | null;
  }>({ isOpen: false, position: null, filePath: null });

  const [actionsMenu, setActionsMenu] = useState<{
    isOpen: boolean;
    position: { x: number; y: number } | null;
    targetPath: string | null;
  }>({ isOpen: false, position: null, targetPath: null });

  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const showToast = useCallback((message: string, type: "success" | "error") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  }, []);

  const saveToConfig = useCallback(
    async (command: string, args: Record<string, unknown>, focusName: string) => {
      try {
        await invoke(command, args);
        await refresh(focusName);
      } catch (err) {
        showToast(String(err), "error");
      }
    },
    [refresh, showToast]
  );

  const handleNewItemConfirm = useCallback(async (name: string) => {
    if (!currentPath || !pendingNew) return;
    const cmd = pendingNew === "folder" ? "create_directory" : "create_file";
    const newPath = await invoke<string>(cmd, { parentDir: currentPath, name });
    // Record the directory where an item was created as a destination
    // (アイテムを作成したディレクトリを目的地として履歴に記録する)
    historyPopup.push(currentPath);
    setPendingNew(null);
    jumpToFile(newPath);
  }, [currentPath, pendingNew, jumpToFile, historyPopup.push]);

  const handleFavoritesSelect = useCallback(
    (item: FavoriteItem) => {
      favoritesPopup.close();
      navigate(item.path);
    },
    [favoritesPopup, navigate]
  );

  const handleHistorySelect = useCallback(
    (item: HistoryEntry) => {
      historyPopup.close();
      navigate(item.path);
    },
    [historyPopup, navigate]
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

  const handleCopyPath = useCallback(() => {
    const entry = entries[selectedIndex];
    if (entry) navigator.clipboard.writeText(entry.path);
  }, [entries, selectedIndex]);

  const handleOpenInTerminal = useCallback(() => {
    const entry = entries[selectedIndex];
    if (!entry) return;
    // Files open their parent directory so the user lands in a useful working location
    // (ファイルの場合は親ディレクトリを開き、即作業できる状態にする)
    const targetPath = entry.is_dir ? entry.path : currentPath;
    invoke("open_in_terminal", { path: targetPath }).catch(console.error);
  }, [entries, selectedIndex, currentPath]);

  const handleAirDrop = useCallback(() => {
    const entry = entries[selectedIndex];
    if (!entry) return;
    invoke("airdrop_share", { path: entry.path }).catch(console.error);
  }, [entries, selectedIndex]);

  const [jumpTargets, setJumpTargets] = useState<Record<string, string>>({});
  const [operationBindings, setOperationBindings] =
    useState<OperationKeybindings>({ delete: "cmd+backspace", copy: "cmd+c", cut: "cmd+x", paste: "cmd+v", quick_look: "space", rename: "cmd+r", favorites: "cmd+g", context_menu: "cmd+j", new_folder: "cmd+shift+n", new_file: "cmd+n", history: "cmd+y", copy_path: "cmd+p", grid_mode_toggle: "tab", fuzzy_finder: "cmd+shift+f", inline_search: "cmd+f", open_in_terminal: "cmd+t", actions: "cmd+shift+x", airdrop: "cmd+i", toggle_select: "v", settings: "cmd+," });

  const {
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

  // Keyboard trigger: position the menu at the right edge of the selected row
  // (キーボードトリガー時は選択行の右端を基準にメニューを表示する)
  const openContextMenuAtRow = useCallback(() => {
    const entry = entries[selectedIndex];
    if (!entry) return;
    // Virtualized lists mount only the visible rows, so the row must be found by its entry
    // index attribute instead of by child position
    // (仮想スクロールでは可視行しかDOMに無いため、子要素の位置ではなく属性で行を引く)
    const rowEl = columnViewRef.current?.querySelector<HTMLElement>(
      `[data-entry-index="${selectedIndex}"]`
    ) ?? undefined;
    if (!rowEl) return;
    const rect = rowEl.getBoundingClientRect();
    // Position the card with an 8px inset from the column's right edge so it stays inside
    // (カラム右端から8px余白を取ってカラム内に収まるようにする。w-52 = 208px)
    contextMenu.open({ x: rect.right - 208 - 8, y: rect.top });
  }, [selectedIndex, entries, contextMenu]);

  // Mouse trigger: use the cursor position directly, matching Finder's right-click behaviour
  // (マウストリガー時はFinderと同様にカーソル位置にメニューを表示する)
  const openContextMenuAtCursor = useCallback((x: number, y: number) => {
    contextMenu.open({ x, y });
  }, [contextMenu]);

  // Shift+Enter trigger: position relative to the selected row's right edge
  // (Shift+Enterトリガー時は選択行の右端を基準にメニューを表示する)
  const handleOpenWith = useCallback(() => {
    const entry = entries[selectedIndex];
    if (!entry) return;
    // Virtualized lists mount only the visible rows, so the row must be found by its entry
    // index attribute instead of by child position
    // (仮想スクロールでは可視行しかDOMに無いため、子要素の位置ではなく属性で行を引く)
    const rowEl = columnViewRef.current?.querySelector<HTMLElement>(
      `[data-entry-index="${selectedIndex}"]`
    ) ?? undefined;
    if (!rowEl) return;
    const rect = rowEl.getBoundingClientRect();
    setOpenWithMenu({ isOpen: true, position: { x: rect.right - 208 - 8, y: rect.top }, filePath: entry.path });
  }, [selectedIndex, entries]);

  // Context menu trigger: position to the right of the context menu card
  // (コンテキストメニュー経由時はカード右隣に配置する)
  const handleOpenWithFromContextMenu = useCallback(() => {
    const entry = entries[selectedIndex];
    if (!entry || !contextMenu.position) return;
    const pos = contextMenu.position;
    setOpenWithMenu({
      isOpen: true,
      position: { x: pos.x + 208 + 8, y: pos.y },
      filePath: entry.path,
    });
  }, [selectedIndex, entries, contextMenu.position]);

  // Escape in OpenWithMenu returns to ContextMenu — only close the submenu, not the parent
  // (Escapeで親のContextMenuに戻るためOpenWithMenuだけ閉じる)
  const closeOpenWith = useCallback(() => {
    setOpenWithMenu({ isOpen: false, position: null, filePath: null });
  }, []);

  // After an app is selected, dismiss the entire menu stack (submenu + parent)
  // (アプリ選択後はサブメニューと親メニューの両方を閉じる)
  const closeOpenWithAndContextMenu = useCallback(() => {
    setOpenWithMenu({ isOpen: false, position: null, filePath: null });
    contextMenu.close();
  }, [contextMenu]);

  // Keyboard trigger: position the Actions menu at the same spot as the context menu would appear
  // (キーボードトリガー時は選択行の右端を基準にActionsメニューを表示する)
  const openActionsMenuAtRow = useCallback(() => {
    const entry = entries[selectedIndex];
    if (!entry) return;
    // Virtualized lists mount only the visible rows, so the row must be found by its entry
    // index attribute instead of by child position
    // (仮想スクロールでは可視行しかDOMに無いため、子要素の位置ではなく属性で行を引く)
    const rowEl = columnViewRef.current?.querySelector<HTMLElement>(
      `[data-entry-index="${selectedIndex}"]`
    ) ?? undefined;
    if (!rowEl) return;
    const rect = rowEl.getBoundingClientRect();
    setActionsMenu({ isOpen: true, position: { x: rect.right - 208 - 8, y: rect.top }, targetPath: entry.path });
  }, [selectedIndex, entries]);

  // Context menu trigger: position to the right of the context menu card
  // (コンテキストメニュー経由時はカード右隣に配置する)
  const openActionsMenuFromContextMenu = useCallback(() => {
    const entry = entries[selectedIndex];
    if (!entry || !contextMenu.position) return;
    const pos = contextMenu.position;
    setActionsMenu({
      isOpen: true,
      position: { x: pos.x + 208 + 8, y: pos.y },
      targetPath: entry.path,
    });
  }, [selectedIndex, entries, contextMenu.position]);

  const closeActionsMenu = useCallback(() => {
    setActionsMenu({ isOpen: false, position: null, targetPath: null });
  }, []);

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

  // Build a Set of matching paths only when inline search is active with a non-empty query
  // (インライン検索中かつクエリがある場合のみMatchingPathのSetを作成しColumnViewに渡す)
  const matchingPaths = useMemo(
    () =>
      inlineSearch.isOpen && inlineSearch.query.length > 0
        ? new Set(inlineSearch.matchingIndices.map((i) => entries[i]?.path).filter(Boolean) as string[])
        : null,
    [inlineSearch.isOpen, inlineSearch.query, inlineSearch.matchingIndices, entries]
  );

  // A range must not pick up rows the user can't see or click: cut entries are hidden, and
  // non-matches are dimmed while searching. The list also shows matches first, unlike the grid
  // (見えない・押せない行を範囲選択に含めない。検索中の一覧はグリッドと違いマッチが先に並ぶ)
  const selectableOrder = useMemo(
    () =>
      (isGridMode ? entries.map((_, i) => i) : inlineSearch.displayIndices).filter((i) => {
        const path = entries[i]?.path;
        return path !== undefined && !cutPaths.has(path) && (!matchingPaths || matchingPaths.has(path));
      }),
    [isGridMode, entries, inlineSearch.displayIndices, cutPaths, matchingPaths]
  );
  const { markedPaths, clearMarks, selectOnly, moveCursor, toggleAt, extendTo } = useMultiSelect(
    entries,
    selectedIndex,
    setSelectedIndex,
    selectableOrder
  );

  // What copy, cut and delete apply to: everything marked, or else the cursor's entry
  // (コピー・カット・削除の対象。選択があればその全部、なければカーソル位置の1件)
  const actionTargets = useMemo(
    () => entries.filter((e, i) => (markedPaths.size > 0 ? markedPaths.has(e.path) : i === selectedIndex)),
    [entries, markedPaths, selectedIndex]
  );

  // Named callbacks shared by keybindings and the context menu so the logic lives in one place
  // (キーバインドとコンテキストメニューの両方から呼ばれるため名前付きコールバックに抽出する)
  const stageTargets = useCallback((operation: "copy" | "cut") => {
    // Skip entries already staged so they don't fly over a second time
    // (一時置き場にある項目にはフライングクローンを生成しない)
    const staged = new Set(clipboard.map((s) => s.entry.path));
    const targets = actionTargets.filter((e) => !staged.has(e.path));
    if (targets.length === 0) return;

    // Record as destination only when something is actually staged
    // (実際にコピー・カットが行われたディレクトリを目的地として履歴に記録する)
    historyPopup.push(currentPath);
    const flyTo = getStagingTarget();
    for (const entry of targets) {
      // Virtualized lists mount only the visible rows, so off-screen entries have no row to fly from
      // (仮想スクロールでは可視行しかDOMに無いため、画面外の項目はアニメーションしない)
      const rowEl = columnViewRef.current?.querySelector<HTMLElement>(
        `[data-entry-index="${entries.indexOf(entry)}"]`
      );
      if (rowEl) addFlyingItem(entry, rowEl.getBoundingClientRect(), flyTo.x, flyTo.y);
    }
    stage(targets, operation);
    // Staged files are shown in the staging area; starting clean lets the next pick add to it
    // (一時置き場に表示されるので選択は解除し、続けて別のファイルを選んで足せるようにする)
    clearMarks();

    if (operation === "copy") return;
    // After the cut animation collapses the rows, move cursor to the next visible entry
    // (カットアニメーションで行が折りたたまれた後、次の表示エントリにカーソルを移動する)
    setTimeout(() => {
      const hidden = new Set([...cutPaths, ...targets.map((e) => e.path)]);
      const next = nearestVisibleIndex(entries, selectedIndex, hidden);
      if (next !== -1) setSelectedIndex(next);
    }, 420);
  }, [entries, selectedIndex, actionTargets, clipboard, cutPaths, currentPath, stage, clearMarks, historyPopup.push]);

  const requestDelete = () => {
    if (actionTargets.length > 0) confirmDelete(actionTargets);
  };

  const handlePasteToDir = useCallback(() => {
    if (clipboard.length === 0) return;

    // Record as destination when files are actually pasted here
    // (ファイルを貼り付けた先を目的地として履歴に記録する)
    historyPopup.push(currentPath);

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

    pasteToDir(currentPath, (focusName) => navigate(currentPath, focusName));
  }, [clipboard, currentPath, pasteToDir, historyPopup.push]);

  useKeybindings({
    selectedIndex,
    entriesCount: entries.length,
    entries,
    setSelectedIndex: moveCursor,
    onToggleMark: () => toggleAt(selectedIndex),
    extendMarks: extendTo,
    markedCount: markedPaths.size,
    clearMarks,
    navigate: () => {
      const entry = entries[selectedIndex];
      if (isGridMode) {
        // In grid mode, L/ArrowRight navigates into dirs AND opens files
        // (グリッドモードではL/ArrowRightでディレクトリ移動もファイルオープンも行う)
        if (entry?.is_dir) navigate(entry.path);
        else if (entry) openSelected(entry.path);
      } else {
        // l only descends into directories; Enter is the sole key to open files
        // (lはディレクトリへの移動専用。ファイルを開くのはEnterのみ)
        if (entry?.is_dir) navigate(entry.path);
      }
    },
    goUp,
    openSelected: () => {
      const entry = entries[selectedIndex];
      if (entry) {
        // Record the directory where a file was opened as a destination
        // (ファイルを開いたディレクトリを目的地として履歴に記録する)
        historyPopup.push(currentPath);
        openSelected(entry.path);
      }
    },
    jumpTargets,
    jumpToDirectory: navigate,
    operationBindings,
    copySelected: () => stageTargets("copy"),
    cutSelected: () => stageTargets("cut"),
    deleteSelected: requestDelete,
    pasteToDir: handlePasteToDir,
    clipboardCount: clipboard.length,
    clearClipboard,
    skipPaths: cutPaths,
    onOpenFuzzyFinder: fuzzyFinder.open,
    isFuzzyFinderOpen: fuzzyFinder.isOpen,
    isBlockingModalOpen: updater.isModalOpen || onboarding.isOpen || isSortMenuOpen || isFolderColorMenuOpen || isJumpKeyMenuOpen,
    onOpenInlineSearch: inlineSearch.open,
    isInlineSearchOpen: inlineSearch.isOpen,
    isInlineSearchConfirmed: inlineSearch.isConfirmed,
    inlineSearchDisplayIndices: inlineSearch.isOpen ? inlineSearch.displayIndices : undefined,
    onOpenFavoritesPopup: favoritesPopup.open,
    isFavoritesPopupOpen: favoritesPopup.isOpen,
    onOpenHistoryPopup: historyPopup.open,
    isHistoryPopupOpen: historyPopup.isOpen,
    onStartRename: () => {
      const entry = entries[selectedIndex];
      if (entry) setPendingRename(entry);
    },
    isRenameOpen: pendingRename !== null,
    onCopyPath: handleCopyPath,
    onOpenInTerminal: handleOpenInTerminal,
    onAirDrop: handleAirDrop,
    onOpenContextMenu: openContextMenuAtRow,
    isContextMenuOpen: contextMenu.isOpen,
    onOpenWith: handleOpenWith,
    isOpenWithOpen: openWithMenu.isOpen,
    onOpenActionsMenu: openActionsMenuAtRow,
    isActionsMenuOpen: actionsMenu.isOpen,
    onCreateFolder: () => setPendingNew("folder"),
    onCreateFile: () => setPendingNew("file"),
    isNewItemOpen: pendingNew !== null,
    onTogglePreviewMode: togglePreviewMode,
    isPreviewMode,
    isGridMode,
    gridColumnCount,
    onToggleGridMode: toggleGridMode,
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

  // Combine both columns so icons are fetched for all visible entries in one pass.
  // Memoized so a held j/k does not walk every entry of a large folder on each step
  // (大きなフォルダでj/kを長押ししたとき、1回ごとに全エントリを走査しないようメモ化する)
  const iconEntries = useMemo(() => [...parentEntries, ...entries], [parentEntries, entries]);
  const icons = useFileIcons(iconEntries);

  const columnsRef = useRef<HTMLDivElement>(null);
  const scrollMemoryRef = useRef(new Map<string, number>());
  useColumnSlide(columnsRef, listedPath, !isPreviewMode && !isGridMode);

  const selectedEntry = entries[selectedIndex] ?? null;
  const selectedJumpKeys = Object.keys(jumpTargets)
    .filter((key) => jumpTargets[key] === selectedEntry?.path)
    .sort();

  const saveJumpKey = async (key: string | null, replace: boolean) => {
    if (!selectedEntry) return;
    const { path, name } = selectedEntry;
    try {
      await invoke("set_jump_key", { path, key, replace });
      // Nothing in the list shows jump keys, so say what the change did
      // (一覧にはジャンプキーが表示されないため、結果を言葉で伝える)
      showToast(
        key ? `Press G then ${key.toUpperCase()} to jump to ${name}` : `Removed the jump key for ${name}`,
        "success"
      );
    } catch (err) {
      showToast(String(err), "error");
    }
    loadJumpTargets();
  };

  return (
    <div className={`relative flex flex-col h-screen bg-zinc-900/5 text-zinc-100 font-mono select-none rounded-xl overflow-hidden border ${import.meta.env.DEV ? "border-2 border-blue-300" : "border-white/40"}`}>
      <div ref={columnsRef} className="flex flex-1 overflow-hidden">
        {/* Hide parent column only in preview mode; grid mode keeps it as a navigation anchor
            (親カラムはプレビューモード時のみ非表示。グリッドモードではナビゲーションの基点として残す) */}
        {!isPreviewMode && (
          <ColumnView
            flexClass={isGridMode ? "flex-[2]" : "flex-[3]"}
            isActive={false}
            dirPath={parentListedPath}
            scrollMemory={scrollMemoryRef.current}
            entries={parentEntries}
            selectedIndex={parentSelectedIndex}
            onSelect={() => { }}
            onNavigate={(entry) => {
              if (!entry.is_dir) return;
              // Clicking the current directory's own entry in the parent column goes up instead of reloading
              // (親カラムで現在ディレクトリのエントリをクリックした場合は上の階層へ移動する)
              if (entry.path === currentPath) goUp();
              else navigate(entry.path);
            }}
            isLoading={false}
            icons={icons}
          />
        )}
        {/* Grid mode: full-width thumbnail grid; normal mode: column list with preview */}
        {isGridMode ? (
          <GridView
            ref={columnViewRef}
            flexClass="flex-[8]"
            dirPath={listedPath}
            entries={entries}
            selectedIndex={selectedIndex}
            onSelect={selectOnly}
            markedPaths={markedPaths}
            onToggleMark={toggleAt}
            onExtendMarks={extendTo}
            onMoveCursor={moveCursor}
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
              historyPopup.push(currentPath);
              await invoke("rename_file", { path: pendingRename!.path, newName });
              setPendingRename(null);
              navigate(currentPath, newName);
            }}
            onRenameCancel={() => setPendingRename(null)}
            onItemContextMenu={(_entry, x, y) => openContextMenuAtCursor(x, y)}
            newItemType={pendingNew}
            newItemInsertAfterIndex={pendingNew !== null ? selectedIndex : null}
            onNewItemConfirm={handleNewItemConfirm}
            onNewItemCancel={() => setPendingNew(null)}
            onColumnCountChange={setGridColumnCount}
            matchingPaths={matchingPaths}
          />
        ) : (
          <>
            {/* Active directory column */}
            <ColumnView
              ref={columnViewRef}
              flexClass={isPreviewMode ? "flex-[2]" : "flex-[4]"}
              dirPath={listedPath}
              scrollMemory={scrollMemoryRef.current}
              entries={entries}
              selectedIndex={selectedIndex}
              onSelect={selectOnly}
              markedPaths={markedPaths}
              onToggleMark={toggleAt}
              onExtendMarks={extendTo}
              onMoveCursor={moveCursor}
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
                // Record as destination when the user renames a file here
                // (リネームを行ったディレクトリを目的地として履歴に記録する)
                historyPopup.push(currentPath);
                await invoke("rename_file", { path: pendingRename!.path, newName });
                setPendingRename(null);
                navigate(currentPath, newName);
              }}
              onRenameCancel={() => setPendingRename(null)}
              onItemContextMenu={(_entry, x, y) => openContextMenuAtCursor(x, y)}
              newItemType={pendingNew}
              newItemInsertAfterIndex={pendingNew !== null ? selectedIndex : null}
              onNewItemConfirm={handleNewItemConfirm}
              onNewItemCancel={() => setPendingNew(null)}
              matchingPaths={matchingPaths}
              sortMatchesFirst={inlineSearch.isOpen && inlineSearch.query.length > 0}
            />
            <Preview
              entry={selectedEntry}
              className={isPreviewMode ? "flex-[8]" : "flex-[3]"}
              icons={icons}
              isPreviewMode={isPreviewMode}
            />
          </>
        )}
      </div>
      {conflictNames && (
        <ConflictDialog
          conflictNames={conflictNames}
          onOverwrite={() => resolveConflict("overwrite")}
          onAddNumber={() => resolveConflict("number")}
          onCancel={() => resolveConflict("cancel")}
        />
      )}
      {pendingDelete && (
        <ConfirmDialog
          entries={pendingDelete}
          onConfirm={() => {
            // Record as destination when the user confirms deletion here
            // (削除を確定したディレクトリを目的地として履歴に記録する)
            historyPopup.push(currentPath);
            const removed = new Set(pendingDelete.map((e) => e.path));
            const next = entries[nearestVisibleIndex(entries, selectedIndex, new Set([...cutPaths, ...removed]))];
            executeDelete([...removed], (error) => {
              if (error) showToast(error, "error");
              // Reload after a failure too, since part of the items may already be gone
              // (途中まで削除されている可能性があるため、失敗時も一覧を取り直す)
              navigate(currentPath, next?.name);
            });
          }}
          onCancel={cancelDelete}
        />
      )}
      <StagingArea
        clipboard={clipboard}
        onClear={clearClipboard}
        onRemove={removeFromClipboard}
        icons={icons}
        lastAction={lastAction}
        pasteProgress={pasteProgress}
      />
      <FlyingClone items={flyingItems} onComplete={removeFlyingItem} />
      {inlineSearch.isOpen && (
        <InlineSearchBar
          query={inlineSearch.query}
          matchCount={inlineSearch.matchingIndices.length}
          currentMatchPosition={inlineSearch.currentMatchPosition}
          isConfirmed={inlineSearch.isConfirmed}
          onQueryChange={inlineSearch.setQuery}
          onNavigateNext={inlineSearch.navigateNext}
          onNavigatePrev={inlineSearch.navigatePrev}
          onClose={inlineSearch.close}
          onConfirm={inlineSearch.confirm}
        />
      )}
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
      <HistoryPopup
        isOpen={historyPopup.isOpen}
        history={historyPopup.history}
        selectedIndex={historyPopup.selectedIndex}
        onSelect={handleHistorySelect}
        onClose={historyPopup.close}
        onMoveUp={historyPopup.moveUp}
        onMoveDown={() => historyPopup.moveDown(historyPopup.history.length)}
      />
      <ContextMenu
        isOpen={contextMenu.isOpen}
        position={contextMenu.position}
        onClose={contextMenu.close}
        hasPaste={clipboard.length > 0}
        isOpenWithOpen={openWithMenu.isOpen}
        isActionsOpen={actionsMenu.isOpen}
        isSortOpen={isSortMenuOpen}
        isFolderColorOpen={isFolderColorMenuOpen}
        isJumpKeyOpen={isJumpKeyMenuOpen}
        folder={selectedEntry?.is_dir ? { isFavorite: selectedEntry.is_favorite, jumpKeys: selectedJumpKeys } : null}
        operationBindings={operationBindings}
        onOpen={() => {
          const entry = entries[selectedIndex];
          if (entry) {
            historyPopup.push(currentPath);
            openSelected(entry.path);
          }
          contextMenu.close();
        }}
        onOpenWith={handleOpenWithFromContextMenu}
        onActions={openActionsMenuFromContextMenu}
        onSort={isPreviewMode ? undefined : () => setIsSortMenuOpen(true)}
        onToggleFavorite={() => {
          if (!selectedEntry) return;
          const { path, name, is_favorite } = selectedEntry;
          void saveToConfig("set_favorite", { path, favorite: !is_favorite }, name);
        }}
        onFolderColor={() => setIsFolderColorMenuOpen(true)}
        onJumpKey={() => {
          // config.toml may have been edited while the window stayed open
          // (ウィンドウを開いたまま設定ファイルが編集されている可能性がある)
          loadJumpTargets();
          setIsJumpKeyMenuOpen(true);
        }}
        onRename={() => {
          const entry = entries[selectedIndex];
          if (entry) setPendingRename(entry);
          contextMenu.close();
        }}
        onCopy={() => { stageTargets("copy"); contextMenu.close(); }}
        onCopyPath={() => { handleCopyPath(); contextMenu.close(); }}
        onOpenInTerminal={() => { handleOpenInTerminal(); contextMenu.close(); }}
        onAirDrop={() => { handleAirDrop(); contextMenu.close(); }}
        onPaste={() => { handlePasteToDir(); contextMenu.close(); }}
        onNewFolder={() => { setPendingNew("folder"); contextMenu.close(); }}
        onNewFile={() => { setPendingNew("file"); contextMenu.close(); }}
        onTrash={() => { requestDelete(); contextMenu.close(); }}
        targetCount={actionTargets.length}
      />
      <OpenWithMenu
        isOpen={openWithMenu.isOpen}
        position={openWithMenu.position}
        filePath={openWithMenu.filePath}
        onClose={closeOpenWith}
        onSelectApp={async (appPath) => {
          const fp = openWithMenu.filePath;
          // Record as destination when the user opens a file with a specific app here
          // (アプリ指定でファイルを開いたディレクトリを目的地として履歴に記録する)
          historyPopup.push(currentPath);
          // Close the full menu stack before the async open so the UI feels instant
          // (UIをすぐ消してからファイルを開くことで操作感を即時にする)
          closeOpenWithAndContextMenu();
          if (fp) await invoke("open_file_with_app", { path: fp, appPath }).catch(console.error);
        }}
      />
      <ActionsMenu
        isOpen={actionsMenu.isOpen}
        position={actionsMenu.position}
        targetPath={actionsMenu.targetPath}
        onClose={closeActionsMenu}
        onActionComplete={(msg) => showToast(msg, "success")}
        onActionError={(msg) => showToast(msg, "error")}
      />
      {!isPreviewMode && (
        <div className="fixed bottom-3 left-3 flex gap-2" style={{ zIndex: 30 }}>
          {/* Without this, a forgotten override looks like the config being ignored
              (切り替えたことを忘れると設定が効いていないように見えるため、適用中は常に示す) */}
          {sortOverride && (
            <button
              className="px-2.5 py-1 rounded-full bg-zinc-800 border border-zinc-600 text-xs text-zinc-300 hover:text-zinc-100 shadow-lg"
              tabIndex={-1}
              onClick={() => setIsSortMenuOpen(true)}
            >
              {sortLabel(sortOverride)}
            </button>
          )}
          {/* Marked rows can be scrolled out of view, so the count tells what a drag will carry
              (選択した行は画面外にあることもあるため、ドラッグで運ぶ件数を示す) */}
          {markedPaths.size > 0 && (
            <span className="px-2.5 py-1 rounded-full bg-blue-600 text-xs text-white shadow-lg">
              {markedPaths.size} selected
            </span>
          )}
        </div>
      )}
      <SortMenu
        isOpen={isSortMenuOpen}
        // Beside the context menu when opened from it, like the other submenus
        // (コンテキストメニューから開いたときは他のサブメニューと同じく隣に並べる)
        position={
          contextMenu.position && {
            x: contextMenu.position.x + 208 + 8,
            y: contextMenu.position.y,
          }
        }
        current={sortOverride}
        onSelect={(sort) => {
          changeSort(sort);
          contextMenu.close();
        }}
        onClose={closeSortMenu}
      />
      <FolderColorMenu
        isOpen={isFolderColorMenuOpen}
        position={
          contextMenu.position && {
            x: contextMenu.position.x + 208 + 8,
            y: contextMenu.position.y,
          }
        }
        current={selectedEntry?.color_label ?? ""}
        onSelect={(color) => {
          contextMenu.close();
          if (!selectedEntry || (color ?? "") === selectedEntry.color_label) return;
          const { path, name } = selectedEntry;
          void saveToConfig("set_folder_color", { path, color }, name);
        }}
        onClose={closeFolderColorMenu}
      />
      <JumpKeyMenu
        isOpen={isJumpKeyMenuOpen}
        position={
          contextMenu.position && {
            x: contextMenu.position.x + 208 + 8,
            y: contextMenu.position.y,
          }
        }
        folderName={selectedEntry?.name ?? ""}
        currentKeys={selectedJumpKeys}
        jumpTargets={jumpTargets}
        onSelect={(key, replace) => {
          contextMenu.close();
          void saveJumpKey(key, replace);
        }}
        onClose={closeJumpKeyMenu}
      />
      {toast && (
        // Fixed bottom-center toast, auto-dismissed after 3 seconds
        // (3秒後に自動消去される固定位置のトースト通知)
        <div
          className={`fixed bottom-6 left-1/2 -translate-x-1/2 px-4 py-2 rounded-lg text-sm font-medium shadow-lg ${
            toast.type === "success"
              ? "bg-zinc-800 text-zinc-100 border border-zinc-600"
              : "bg-red-900/80 text-red-100 border border-red-700"
          }`}
          style={{ zIndex: 100 }}
        >
          {toast.message}
        </div>
      )}
      <UpdatePrompt
        state={updater.state}
        currentVersion={updater.currentVersion}
        isBusy={updater.isBusy}
        onInstall={updater.install}
        onDismiss={updater.dismiss}
      />

      <OnboardingGuide
        keys={onboarding.keys}
        isOpen={onboarding.isOpen}
        onClose={onboarding.close}
      />
    </div>
  );
}

export default App;
