import { useEffect } from "react";

interface KeybindingOptions {
  isSearchFocused: boolean;
  selectedIndex: number;
  entriesCount: number;
  setSelectedIndex: (index: number) => void;
  navigate: () => void;
  goUp: () => void;
  focusSearch: () => void;
  openSelected: () => void;
}

export function useKeybindings({
  isSearchFocused,
  selectedIndex,
  entriesCount,
  setSelectedIndex,
  navigate,
  goUp,
  focusSearch,
  openSelected,
}: KeybindingOptions) {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // While the search bar has focus, all keys go to the input;
      // only the SearchBar itself handles Escape to return focus
      if (isSearchFocused) return;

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
        case "/":
          // Prevent the slash from being typed into the input before it's focused
          e.preventDefault();
          focusSearch();
          break;
        case "Enter":
          e.preventDefault();
          openSelected();
          break;
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    isSearchFocused,
    selectedIndex,
    entriesCount,
    setSelectedIndex,
    navigate,
    goUp,
    focusSearch,
    openSelected,
  ]);
}
