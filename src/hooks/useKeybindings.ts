import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";

interface KeybindingOptions {
  selectedIndex: number;
  entriesCount: number;
  setSelectedIndex: (index: number) => void;
  navigate: () => void;
  goUp: () => void;
  openSelected: () => void;
}

export function useKeybindings({
  selectedIndex,
  entriesCount,
  setSelectedIndex,
  navigate,
  goUp,
  openSelected,
}: KeybindingOptions) {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      switch (e.key) {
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
  ]);
}
