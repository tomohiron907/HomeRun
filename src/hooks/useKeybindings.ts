import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";

interface KeybindingOptions {
  selectedIndex: number;
  entriesCount: number;
  entries: { path: string }[];  // Needed to check skip paths by index
  setSelectedIndex: (index: number) => void;
  navigate: () => void;
  goUp: () => void;
  openSelected: () => void;
  jumpTargets: Record<string, string>;
  jumpToDirectory: (path: string) => void;
  operationBindings: { delete: string; copy: string; paste: string; context_menu: string; new_folder: string; new_file: string; history: string; copy_path: string; grid_mode_toggle: string; fuzzy_finder: string; inline_search: string };
  copySelected: () => void;
  cutSelected: () => void;
  deleteSelected: () => void;
  pasteToDir: () => void;
  clipboardCount: number;
  clearClipboard: () => void;
  skipPaths?: Set<string>;  // Paths to skip during j/k navigation (e.g. cut entries)
  onOpenFuzzyFinder: () => void;
  isFuzzyFinderOpen: boolean;
  onOpenInlineSearch: () => void;
  isInlineSearchOpen: boolean;
  onOpenFavoritesPopup: () => void;
  isFavoritesPopupOpen: boolean;
  onOpenHistoryPopup: () => void;
  isHistoryPopupOpen: boolean;
  onStartRename: () => void;
  isRenameOpen: boolean;
  onOpenContextMenu: () => void;
  isContextMenuOpen: boolean;
  onOpenWith: () => void;
  isOpenWithOpen: boolean;
  onCreateFolder: () => void;
  onCreateFile: () => void;
  isNewItemOpen: boolean;
  onCopyPath: () => void;
  onTogglePreviewMode: () => void;
  isPreviewMode: boolean;
  isGridMode: boolean;
  gridColumnCount: number;
  onToggleGridMode: () => void;
}

// Parse a keybinding string like "cmd+j" or "ctrl+shift+k" into its modifiers and key.
// Allows config-driven bindings without hardcoding modifier checks at each call site.
// Normalise " " → "space" so config strings like "shift+space" match the Space key event.
// (設定ファイルのキーバインド文字列をパースして各コールサイトでのハードコードを避ける。スペースキーを正規化する)
function matchesKeybinding(e: KeyboardEvent, binding: string): boolean {
  const parts = binding.toLowerCase().split("+");
  const key = parts[parts.length - 1];
  const mods = parts.slice(0, -1);
  // e.key for the Space bar is " " but config strings use "space"
  // (スペースバーのe.keyは" "だが設定文字列は"space"なので正規化する)
  const eventKey = e.key === " " ? "space" : e.key.toLowerCase();
  return (
    eventKey === key &&
    e.metaKey === (mods.includes("cmd") || mods.includes("meta")) &&
    e.ctrlKey === mods.includes("ctrl") &&
    e.altKey === (mods.includes("alt") || mods.includes("option")) &&
    e.shiftKey === mods.includes("shift")
  );
}

export function useKeybindings({
  selectedIndex,
  entriesCount,
  entries,
  setSelectedIndex,
  navigate,
  goUp,
  openSelected,
  jumpTargets,
  jumpToDirectory,
  operationBindings,
  copySelected,
  cutSelected,
  deleteSelected,
  pasteToDir,
  clipboardCount,
  clearClipboard,
  skipPaths,
  onOpenFuzzyFinder,
  isFuzzyFinderOpen,
  onOpenInlineSearch,
  isInlineSearchOpen,
  onOpenFavoritesPopup,
  isFavoritesPopupOpen,
  onOpenHistoryPopup,
  isHistoryPopupOpen,
  onStartRename,
  isRenameOpen,
  onOpenContextMenu,
  isContextMenuOpen,
  onOpenWith,
  isOpenWithOpen,
  onCreateFolder,
  onCreateFile,
  isNewItemOpen,
  onCopyPath,
  onTogglePreviewMode,
  isPreviewMode,
  isGridMode,
  gridColumnCount,
  onToggleGridMode,
}: KeybindingOptions) {
  // Track g-prefix state with a ref to avoid re-renders and stale closure issues
  // (useRefで管理することで再レンダリングなしかつ古いクロージャ問題を回避する)
  const gPendingRef = useRef(false);
  const gTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Track the first key of a two-key operation sequence (dd / yy etc.)
  // (ddやyyなど2キーシーケンスの1文字目を追跡する)
  const opPendingKeyRef = useRef<string | null>(null);
  const opTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // All navigation is disabled while the fuzzy finder has focus
      // (ファジーファインダーが開いている間はナビゲーションをすべて無効にする)
      if (isFuzzyFinderOpen) return;

      // All navigation is disabled while inline search has focus (its own handler takes over)
      // (インライン検索が開いている間は自身のハンドラに委ねてここでは何もしない)
      if (isInlineSearchOpen) return;

      // All navigation is disabled while the favorites popup has focus
      // (お気に入りポップアップが開いている間はナビゲーションをすべて無効にする)
      if (isFavoritesPopupOpen) return;

      // All navigation is disabled while the history popup has focus
      // (履歴ポップアップが開いている間はナビゲーションをすべて無効にする)
      if (isHistoryPopupOpen) return;

      // All navigation is disabled while an inline rename input is active
      // (インラインリネーム入力中はすべてのナビゲーションを無効にする)
      if (isRenameOpen) return;

      // All navigation is disabled while a new-item inline input is active
      // (新規アイテムのインライン入力中はすべてのナビゲーションを無効にする)
      if (isNewItemOpen) return;

      // All navigation is disabled while the context menu is open (its own handler takes over)
      // (コンテキストメニューが開いている間は自身のハンドラに委ねてここでは何もしない)
      if (isContextMenuOpen) return;

      // All navigation is disabled while the Open With menu is open (its own handler takes over)
      // (Open Withメニューが開いている間は自身のハンドラに委ねてここでは何もしない)
      if (isOpenWithOpen) return;

      // Config-driven shortcut to open inline search (filter within the current directory)
      // (設定可能なキーでカレントディレクトリのインライン検索を開く)
      if (matchesKeybinding(e, operationBindings.inline_search)) {
        e.preventDefault();
        onOpenInlineSearch();
        return;
      }
      // Config-driven shortcut to open the global fuzzy finder (cross-directory search)
      // (設定可能なキーでディレクトリをまたぐグローバルなファジーファインダーを開く)
      if (matchesKeybinding(e, operationBindings.fuzzy_finder)) {
        e.preventDefault();
        onOpenFuzzyFinder();
        return;
      }

      // Cmd+G opens the favorites popup; metaKey distinguishes it from bare `g` (g-prefix mode)
      // (metaKeyでbare gとのg-prefixモードとの競合を防ぐ)
      if (e.metaKey && e.key === "g") {
        e.preventDefault();
        onOpenFavoritesPopup();
        return;
      }

      // Config-driven keybinding for the history popup (default: Cmd+Y)
      // (設定可能なキーで履歴ポップアップを開く、デフォルトはCmd+Y)
      if (matchesKeybinding(e, operationBindings.history)) {
        e.preventDefault();
        onOpenHistoryPopup();
        return;
      }

      // Cmd+R mirrors Finder's inline rename shortcut
      // (FinderのインラインリネームショートカットCmd+Rを踏襲する)
      if (e.metaKey && e.key === "r") {
        e.preventDefault();
        onStartRename();
        return;
      }

      // Config-driven shortcuts to create a new folder / file inline
      // (設定可能なショートカットでインライン入力による新規フォルダ・ファイル作成を開始する)
      if (matchesKeybinding(e, operationBindings.new_folder)) {
        e.preventDefault();
        onCreateFolder();
        return;
      }
      if (matchesKeybinding(e, operationBindings.new_file)) {
        e.preventDefault();
        onCreateFile();
        return;
      }

      // Config-driven keybinding to copy the selected item's path to the clipboard (default: Cmd+P)
      // (設定可能なキーでパスをクリップボードにコピーする、デフォルトはCmd+P)
      if (matchesKeybinding(e, operationBindings.copy_path)) {
        e.preventDefault();
        onCopyPath();
        return;
      }

      // Configurable keybinding to open the context menu (default: Cmd+J)
      // (設定可能なキーでコンテキストメニューを開く、デフォルトはCmd+J)
      if (matchesKeybinding(e, operationBindings.context_menu)) {
        e.preventDefault();
        onOpenContextMenu();
        return;
      }

      // Grid mode toggle is disabled while in preview mode — Space is the sole exit key there
      // (プレビューモード中はグリッドトグルを無効化し、SpaceのみでQuick Lookを抜けられるようにする)
      if (!isPreviewMode && matchesKeybinding(e, operationBindings.grid_mode_toggle)) {
        e.preventDefault();
        onToggleGridMode();
        return;
      }

      // Shift+Enter selects the opening app; plain Enter opens with the default
      // (Shift+Enterでアプリ選択、plainなEnterはデフォルトアプリで開く)
      if (e.key === "Enter" && e.shiftKey) {
        e.preventDefault();
        onOpenWith();
        return;
      }

      // When g is pending, the next key selects the jump target instead of the normal action
      // (g入力待ち中は次のキーを通常アクションではなくジャンプターゲット選択として扱う)
      if (gPendingRef.current) {
        e.preventDefault();
        gPendingRef.current = false;
        if (gTimerRef.current !== null) {
          clearTimeout(gTimerRef.current);
          gTimerRef.current = null;
        }
        const path = jumpTargets[e.key];
        if (path) jumpToDirectory(path);
        return;
      }

      // Command+C / Command+X / Command+V — system shortcuts for copy/cut/paste
      if (e.metaKey && e.key === "c") {
        e.preventDefault();
        copySelected();
        return;
      }
      if (e.metaKey && e.key === "x") {
        e.preventDefault();
        cutSelected();
        return;
      }
      if (e.metaKey && e.key === "v") {
        e.preventDefault();
        pasteToDir();
        return;
      }

      // Complete a pending two-key operation sequence if the second key matches
      // (2キーシーケンスの待機中に2文字目が来たら操作を実行する)
      if (opPendingKeyRef.current !== null) {
        const pending = opPendingKeyRef.current;
        opPendingKeyRef.current = null;
        if (opTimerRef.current !== null) {
          clearTimeout(opTimerRef.current);
          opTimerRef.current = null;
        }

        const isSecondKey = (binding: string) =>
          binding.length === 2 &&
          binding[0] === pending &&
          binding[1] === e.key;

        if (isSecondKey(operationBindings.delete)) {
          e.preventDefault();
          deleteSelected();
          return;
        }
        if (isSecondKey(operationBindings.copy)) {
          e.preventDefault();
          copySelected();
          return;
        }
        // Pending key did not complete any sequence; fall through to normal handling
      }

      // Single-key paste binding
      if (
        operationBindings.paste.length === 1 &&
        e.key === operationBindings.paste
      ) {
        e.preventDefault();
        pasteToDir();
        return;
      }

      // Start a two-key operation sequence if the pressed key matches a first character
      // (2キーシーケンスの1文字目に一致したら待機状態に入る)
      const twoKeyBindings = [operationBindings.delete, operationBindings.copy];
      const matchedFirst = twoKeyBindings.find(
        (b) => b.length === 2 && b[0] === e.key
      );
      if (matchedFirst) {
        e.preventDefault();
        opPendingKeyRef.current = e.key;
        opTimerRef.current = setTimeout(() => {
          opPendingKeyRef.current = null;
          opTimerRef.current = null;
        }, 1000);
        return;
      }

      // Grid mode overrides hjkl for 2D navigation; H/L and arrows retain parent/child movement
      // (グリッドモードはhjklを2Dナビゲーションに変更する。H/Lと矢印キーは親/子移動を維持する)
      if (isGridMode) {
        switch (e.key) {
          case "h": {
            // Move left within the current row; stop at the first column
            // (現在行内で左移動し、先頭列で止まる)
            e.preventDefault();
            const col = selectedIndex % gridColumnCount;
            if (col > 0) setSelectedIndex(selectedIndex - 1);
            break;
          }
          case "l": {
            // Move right within the current row; stop at the last column or last entry
            // (現在行内で右移動し、最終列または最終エントリで止まる)
            e.preventDefault();
            const col = selectedIndex % gridColumnCount;
            if (col < gridColumnCount - 1 && selectedIndex + 1 < entriesCount) {
              let next = selectedIndex + 1;
              while (next < entriesCount && skipPaths?.has(entries[next]?.path)) next++;
              if (next < entriesCount) setSelectedIndex(next);
            }
            break;
          }
          case "j":
          case "ArrowDown": {
            // Move down one row; stay within bounds
            // (1行下に移動し、範囲外では止まる)
            e.preventDefault();
            const next = selectedIndex + gridColumnCount;
            if (next < entriesCount) setSelectedIndex(next);
            break;
          }
          case "k":
          case "ArrowUp": {
            // Move up one row; stay within bounds
            // (1行上に移動し、範囲外では止まる)
            e.preventDefault();
            const prev = selectedIndex - gridColumnCount;
            if (prev >= 0) setSelectedIndex(prev);
            break;
          }
          case "g":
            // Enter g-prefix mode for jump shortcuts — same behaviour as normal mode
            // (ジャンプショートカット用のgプレフィックスモードに入る — 通常モードと同じ)
            e.preventDefault();
            gPendingRef.current = true;
            gTimerRef.current = setTimeout(() => {
              gPendingRef.current = false;
              gTimerRef.current = null;
            }, 1000);
            break;
          case "H":
          case "ArrowLeft":
            // Parent directory navigation — same as normal mode's h
            // (親ディレクトリへの移動 — 通常モードのhと同じ)
            e.preventDefault();
            goUp();
            break;
          case "L":
          case "ArrowRight":
            // Enter directory or open file — same as normal mode's l/Enter for dirs
            // (ディレクトリへ入るまたはファイルを開く — 通常モードのl/Enterと同じ)
            e.preventDefault();
            navigate();
            break;
          case "Enter":
            e.preventDefault();
            openSelected();
            break;
          case " ":
            // Space enters Quick Look even from grid mode, consistent with normal mode
            // (グリッドモードからでも通常モードと同様にSpaceでクイックルックに入れるようにする)
            e.preventDefault();
            onTogglePreviewMode();
            break;
        }

        // Escape in grid mode follows the same cascade as normal mode — grid toggle is Tab-only
        // (グリッドモード中のEscapeは通常モードと同じカスケードで動作する。グリッドトグルはTabのみ)
        if (e.key === "Escape") {
          e.preventDefault();
          if (clipboardCount > 0) {
            clearClipboard();
          } else {
            invoke("hide_window");
          }
          return;
        }

        return;
      }

      switch (e.key) {
        case " ":
          e.preventDefault();
          onTogglePreviewMode();
          break;
        case "/":
          // `/` mirrors Vim's search command and opens inline search for the current directory
          // (Vimの検索コマンドと同じ `/` でカレントディレクトリのインライン検索を開く)
          e.preventDefault();
          onOpenInlineSearch();
          break;
        case "g":
          // Enter g-prefix mode; auto-cancel after 1 s to prevent stuck state
          // (1秒後に自動キャンセルしてgが宙ぶらりんになるのを防ぐ)
          e.preventDefault();
          gPendingRef.current = true;
          gTimerRef.current = setTimeout(() => {
            gPendingRef.current = false;
            gTimerRef.current = null;
          }, 1000);
          break;
        case "j":
        case "J":
        case "ArrowDown": {
          e.preventDefault();
          // Skip hidden (cut) entries when moving down
          // (下移動時にカット済み非表示エントリをスキップする)
          let next = selectedIndex + 1;
          while (next < entriesCount && skipPaths?.has(entries[next]?.path)) next++;
          if (next < entriesCount) setSelectedIndex(next);
          break;
        }
        case "k":
        case "K":
        case "ArrowUp": {
          e.preventDefault();
          // Skip hidden (cut) entries when moving up
          // (上移動時にカット済み非表示エントリをスキップする)
          let prev = selectedIndex - 1;
          while (prev >= 0 && skipPaths?.has(entries[prev]?.path)) prev--;
          if (prev >= 0) setSelectedIndex(prev);
          break;
        }
        case "l":
        case "L":
        case "ArrowRight":
          e.preventDefault();
          navigate();
          break;
        case "h":
        case "H":
        case "ArrowLeft":
          e.preventDefault();
          // Exit preview mode first so the user returns to normal browsing state before navigating up
          // (上移動前にプレビューモードを終了して通常ブラウジング状態に戻す)
          if (isPreviewMode) onTogglePreviewMode();
          goUp();
          break;
        case "Enter":
          e.preventDefault();
          openSelected();
          break;
        case "Escape":
          // Exit preview mode first; only fall through to clipboard/hide when already in normal mode
          // (まずプレビューモードを終了し、通常モード時のみクリップボードクリアやウィンドウ非表示に進む)
          e.preventDefault();
          if (isPreviewMode) {
            onTogglePreviewMode();
          } else if (clipboardCount > 0) {
            clearClipboard();
          } else {
            invoke("hide_window");
          }
          break;
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    selectedIndex,
    entriesCount,
    entries,
    setSelectedIndex,
    navigate,
    goUp,
    openSelected,
    jumpTargets,
    jumpToDirectory,
    operationBindings,
    copySelected,
    cutSelected,
    deleteSelected,
    pasteToDir,
    clipboardCount,
    clearClipboard,
    skipPaths,
    onOpenFuzzyFinder,
    isFuzzyFinderOpen,
    onOpenInlineSearch,
    isInlineSearchOpen,
    onOpenFavoritesPopup,
    isFavoritesPopupOpen,
    onOpenHistoryPopup,
    isHistoryPopupOpen,
    onStartRename,
    isRenameOpen,
    onOpenContextMenu,
    isContextMenuOpen,
    onOpenWith,
    isOpenWithOpen,
    onCreateFolder,
    onCreateFile,
    isNewItemOpen,
    onCopyPath,
    onTogglePreviewMode,
    isPreviewMode,
    isGridMode,
    gridColumnCount,
    onToggleGridMode,
  ]);
}
