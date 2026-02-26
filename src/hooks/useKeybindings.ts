import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";

interface KeybindingOptions {
  selectedIndex: number;
  entriesCount: number;
  setSelectedIndex: (index: number) => void;
  navigate: () => void;
  goUp: () => void;
  openSelected: () => void;
  jumpTargets: Record<string, string>;
  jumpToDirectory: (path: string) => void;
}

export function useKeybindings({
  selectedIndex,
  entriesCount,
  setSelectedIndex,
  navigate,
  goUp,
  openSelected,
  jumpTargets,
  jumpToDirectory,
}: KeybindingOptions) {
  // Track g-prefix state with a ref to avoid re-renders and stale closure issues
  // (useRefで管理することで再レンダリングなしかつ古いクロージャ問題を回避する)
  const gPendingRef = useRef(false);
  const gTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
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
          e.preventDefault();
          setSelectedIndex(Math.min(selectedIndex + 1, entriesCount - 1));
          break;
        case "k":
          e.preventDefault();
          setSelectedIndex(Math.max(selectedIndex - 1, 0));
          break;
        case "l":
          e.preventDefault();
          navigate();
          break;
        case "h":
          e.preventDefault();
          goUp();
          break;
        case "Enter":
          e.preventDefault();
          openSelected();
          break;
        case "Escape":
          // Escape dismisses the launcher window entirely
          // (EscapeでランチャーウィンドウをはEscapeで非表示にする)
          e.preventDefault();
          invoke("hide_window");
          break;
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    selectedIndex,
    entriesCount,
    setSelectedIndex,
    navigate,
    goUp,
    openSelected,
    jumpTargets,
    jumpToDirectory,
  ]);
}
