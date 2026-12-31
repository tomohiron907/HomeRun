import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";

interface KeybindingOptions {
  selectedIndex: number;
  entriesCount: number;
  entries: { path: string }[];  // Needed to check skip paths by index
  setSelectedIndex: (index: number) => void;
  extendMarks: (index: number) => void;
  onToggleMark: () => void;
  markedCount: number;
  clearMarks: () => void;
  navigate: () => void;
  goUp: () => void;
  openSelected: () => void;
  jumpTargets: Record<string, string>;
  jumpToDirectory: (path: string) => void;
  operationBindings: { delete: string; copy: string; cut: string; paste: string; quick_look: string; rename: string; favorites: string; context_menu: string; new_folder: string; new_file: string; history: string; copy_path: string; grid_mode_toggle: string; fuzzy_finder: string; inline_search: string; open_in_terminal: string; actions: string; airdrop: string; toggle_select: string; settings: string };
  copySelected: () => void;
  cutSelected: () => void;
  deleteSelected: () => void;
  pasteToDir: () => void;
  clipboardCount: number;
  clearClipboard: () => void;
  skipPaths?: Set<string>;  // Paths to skip during j/k navigation (e.g. cut entries)
  onOpenFuzzyFinder: () => void;
  isFuzzyFinderOpen: boolean;
  isBlockingModalOpen: boolean;
  onOpenInlineSearch: () => void;
  isInlineSearchOpen: boolean;
  isInlineSearchConfirmed: boolean;
  inlineSearchDisplayIndices?: number[];  // When set, j/k follows this display order instead of original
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
  onOpenInTerminal: () => void;
  onAirDrop: () => void;
  onOpenActionsMenu: () => void;
  isActionsMenuOpen: boolean;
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
  extendMarks,
  onToggleMark,
  markedCount,
  clearMarks,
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
  isBlockingModalOpen,
  onOpenInlineSearch,
  isInlineSearchOpen,
  isInlineSearchConfirmed,
  inlineSearchDisplayIndices,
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
  onOpenInTerminal,
  onAirDrop,
  onOpenActionsMenu,
  isActionsMenuOpen,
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

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // All navigation is disabled while the fuzzy finder has focus
      // (ファジーファインダーが開いている間はナビゲーションをすべて無効にする)
      if (isFuzzyFinderOpen) return;

      // Updater and guide modals sit on top of the app, so no key should reach navigation
      // (アップデータ／ガイドのモーダル表示中はキー操作をナビゲーションに通さない)
      if (isBlockingModalOpen) return;

      // Navigation is disabled while inline search is in typing mode; confirmed mode allows navigation
      // (入力中のインライン検索はすべてのナビゲーションを無効にする。確定後は通常ナビゲーションを許可する)
      if (isInlineSearchOpen && !isInlineSearchConfirmed) return;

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

      // All navigation is disabled while the Actions menu is open (its own handler takes over)
      // (Actionsメニューが開いている間は自身のハンドラに委ねてここでは何もしない)
      if (isActionsMenuOpen) return;

      // Checked before the shortcuts below because those can be bare keys too: with
      // inline_search = "f", a folder registered under f could never be reached
      // (下のショートカットには "f" のような単独キーも設定できるため先に判定する。
      //  後にすると、同じキーに登録したフォルダへジャンプできない)
      if (gPendingRef.current) {
        // Shift arrives as its own event before a key such as "?" and must not end the wait
        // ("?" などの前にShift単独のイベントが届くため、そこで待機を終わらせない)
        if (["Shift", "Meta", "Control", "Alt", "CapsLock"].includes(e.key)) return;
        gPendingRef.current = false;
        if (gTimerRef.current !== null) {
          clearTimeout(gTimerRef.current);
          gTimerRef.current = null;
        }
        // Combinations such as Cmd+C keep their usual meaning (Cmd+Cなどは通常どおり扱う)
        if (!e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          const path = jumpTargets[e.key];
          if (path) jumpToDirectory(path);
          return;
        }
      }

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

      // Config-driven keybinding for the favorites popup (default: Cmd+G)
      // metaKey check is no longer needed since matchesKeybinding handles modifier parsing,
      // and the favorites binding is checked before bare `g` reaches the switch statement.
      // (matchesKeybindingが修飾キーを解析するためmetaKeyの個別チェックは不要。bare gより先に評価する)
      if (matchesKeybinding(e, operationBindings.favorites)) {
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

      // Config-driven keybinding for rename (default: Cmd+R, mirrors Finder)
      // (設定可能なリネームショートカット。デフォルトはFinderと同じCmd+R)
      if (matchesKeybinding(e, operationBindings.rename)) {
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

      // Config-driven keybinding to open the focused directory (or file's parent) in a terminal (default: Cmd+T)
      // (設定可能なキーでターミナルを開く、デフォルトはCmd+T)
      if (matchesKeybinding(e, operationBindings.open_in_terminal)) {
        e.preventDefault();
        onOpenInTerminal();
        return;
      }

      // Config-driven keybinding to share the selected item via AirDrop (default: Cmd+I)
      // (設定可能なキーでAirDrop共有を開始する、デフォルトはCmd+I)
      if (matchesKeybinding(e, operationBindings.airdrop)) {
        e.preventDefault();
        onAirDrop();
        return;
      }

      // Config-driven keybinding to open config.toml in the system text editor (default: Cmd+,)
      // Invoked directly rather than via a callback prop because it touches no UI state
      // (UI状態を伴わないためコールバックを介さず直接invokeする)
      if (matchesKeybinding(e, operationBindings.settings)) {
        e.preventDefault();
        invoke("open_settings").catch(console.error);
        return;
      }

      // Configurable keybinding to open the context menu (default: Cmd+J)
      // (設定可能なキーでコンテキストメニューを開く、デフォルトはCmd+J)
      if (matchesKeybinding(e, operationBindings.context_menu)) {
        e.preventDefault();
        onOpenContextMenu();
        return;
      }

      // Config-driven keybinding to open the Actions menu directly (default: Cmd+Shift+X)
      // (設定可能なキーでActionsメニューを直接開く、デフォルトはCmd+Shift+X)
      if (matchesKeybinding(e, operationBindings.actions)) {
        e.preventDefault();
        onOpenActionsMenu();
        return;
      }

      // Grid mode toggle is disabled while in preview mode — quick_look is the sole exit key there
      // (プレビューモード中はグリッドトグルを無効化し、quick_lookのみでQuick Lookを抜けられるようにする)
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

      // Mac-standard copy / cut / paste shortcuts, now config-driven (default: Cmd+C/X/V)
      // (Mac標準のコピー・カット・ペーストを設定可能にしたもの。デフォルトはCmd+C/X/V)
      if (matchesKeybinding(e, operationBindings.copy)) {
        // Everything outside the preview pane is select-none, so a non-empty selection can
        // only be preview text. Bail without preventDefault so WebKit performs the native
        // text copy instead of this binding copying the file.
        // (プレビュー以外はselect-noneのため、選択がある＝プレビュー内のテキスト。
        //  preventDefaultせずに抜けてWebKit標準のテキストコピーに委ねる)
        const textSelection = window.getSelection();
        if (textSelection && !textSelection.isCollapsed && textSelection.toString().length > 0) {
          return;
        }
        e.preventDefault();
        copySelected();
        return;
      }
      if (matchesKeybinding(e, operationBindings.cut)) {
        e.preventDefault();
        cutSelected();
        return;
      }
      if (matchesKeybinding(e, operationBindings.paste)) {
        e.preventDefault();
        pasteToDir();
        return;
      }

      // Config-driven delete (default: Cmd+Backspace, matching macOS Finder trash shortcut)
      // (設定可能な削除ショートカット。デフォルトはmacOS FinderのCmd+Backspace)
      if (matchesKeybinding(e, operationBindings.delete)) {
        e.preventDefault();
        deleteSelected();
        return;
      }

      // Quick Look toggle applies in both normal and grid modes, so it's checked before
      // the mode-specific switch statements to avoid duplicating the handler.
      // (Quick Lookはノーマルとグリッドモードどちらでも有効なため、モード分岐より先にチェックする)
      if (matchesKeybinding(e, operationBindings.quick_look)) {
        e.preventDefault();
        onTogglePreviewMode();
        return;
      }

      // Checked after every other shortcut so that a config written before this key existed
      // keeps working if it already uses the same one
      // (このキーができる前の設定で同じキーを使っていても、そちらが優先されるよう最後に判定する)
      if (matchesKeybinding(e, operationBindings.toggle_select)) {
        e.preventDefault();
        onToggleMark();
        return;
      }

      // shiftKey rather than the letter's case, so that Caps Lock doesn't start marking
      // (Caps Lock中のJ/Kで選択が始まらないよう、大文字かどうかではなくshiftKeyで判定する)
      const moveCursor = e.shiftKey ? extendMarks : setSelectedIndex;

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
          case "J":
          case "ArrowDown": {
            // Move down one row; stay within bounds
            // (1行下に移動し、範囲外では止まる)
            e.preventDefault();
            const next = selectedIndex + gridColumnCount;
            if (next < entriesCount) moveCursor(next);
            break;
          }
          case "k":
          case "K":
          case "ArrowUp": {
            // Move up one row; stay within bounds
            // (1行上に移動し、範囲外では止まる)
            e.preventDefault();
            const prev = selectedIndex - gridColumnCount;
            if (prev >= 0) moveCursor(prev);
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
        }

        // Escape in grid mode follows the same cascade as normal mode — grid toggle is Tab-only
        // (グリッドモード中のEscapeは通常モードと同じカスケードで動作する。グリッドトグルはTabのみ)
        if (e.key === "Escape") {
          e.preventDefault();
          if (markedCount > 0) {
            clearMarks();
          } else if (clipboardCount > 0) {
            clearClipboard();
          } else {
            invoke("hide_window");
          }
          return;
        }

        return;
      }

      switch (e.key) {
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
          if (inlineSearchDisplayIndices && inlineSearchDisplayIndices.length > 0) {
            // Follow display order (matches-first) so j moves visually downward in the sorted list
            // (マッチ優先ソート時はj/kが視覚的な表示順で動くようにする)
            const pos = inlineSearchDisplayIndices.indexOf(selectedIndex);
            const nextPos = pos === -1 ? 0 : pos + 1;
            if (nextPos < inlineSearchDisplayIndices.length) {
              moveCursor(inlineSearchDisplayIndices[nextPos]);
            }
          } else {
            // Skip hidden (cut) entries when moving down
            // (下移動時にカット済み非表示エントリをスキップする)
            let next = selectedIndex + 1;
            while (next < entriesCount && skipPaths?.has(entries[next]?.path)) next++;
            if (next < entriesCount) moveCursor(next);
          }
          break;
        }
        case "k":
        case "K":
        case "ArrowUp": {
          e.preventDefault();
          if (inlineSearchDisplayIndices && inlineSearchDisplayIndices.length > 0) {
            // Follow display order (matches-first) so k moves visually upward in the sorted list
            // (マッチ優先ソート時はkが視覚的な表示順で上移動する)
            const pos = inlineSearchDisplayIndices.indexOf(selectedIndex);
            const prevPos = pos === -1 ? inlineSearchDisplayIndices.length - 1 : pos - 1;
            if (prevPos >= 0) {
              moveCursor(inlineSearchDisplayIndices[prevPos]);
            }
          } else {
            // Skip hidden (cut) entries when moving up
            // (上移動時にカット済み非表示エントリをスキップする)
            let prev = selectedIndex - 1;
            while (prev >= 0 && skipPaths?.has(entries[prev]?.path)) prev--;
            if (prev >= 0) moveCursor(prev);
          }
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
          } else if (markedCount > 0) {
            clearMarks();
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
    extendMarks,
    onToggleMark,
    markedCount,
    clearMarks,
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
    isBlockingModalOpen,
    onOpenInlineSearch,
    isInlineSearchOpen,
    isInlineSearchConfirmed,
    inlineSearchDisplayIndices,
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
    onOpenInTerminal,
    onAirDrop,
    onOpenActionsMenu,
    isActionsMenuOpen,
    onTogglePreviewMode,
    isPreviewMode,
    isGridMode,
    gridColumnCount,
    onToggleGridMode,
  ]);
}
