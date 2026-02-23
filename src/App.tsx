import { useState, useRef } from "react";
import ColumnView from "./components/ColumnView";
import SearchBar from "./components/SearchBar";
import Preview from "./components/Preview";
import { useFileState } from "./hooks/useFileState";
import { useKeybindings } from "./hooks/useKeybindings";

function App() {
  const searchBarRef = useRef<HTMLInputElement>(null);
  const [isSearchFocused, setIsSearchFocused] = useState(false);

  const {
    currentPath,
    entries,
    selectedIndex,
    setSelectedIndex,
    navigate,
    goUp,
    openSelected,
    search,
    isLoading,
  } = useFileState();

  useKeybindings({
    isSearchFocused,
    selectedIndex,
    entriesCount: entries.length,
    setSelectedIndex,
    navigate: () => {
      const entry = entries[selectedIndex];
      if (!entry) return;
      if (entry.is_dir) navigate(entry.path);
      else openSelected(entry.path);
    },
    goUp,
    focusSearch: () => searchBarRef.current?.focus(),
    openSelected: () => {
      const entry = entries[selectedIndex];
      if (entry) openSelected(entry.path);
    },
  });

  const selectedEntry = entries[selectedIndex] ?? null;

  return (
    <div className="flex flex-col h-screen bg-zinc-900/5 text-zinc-100 font-mono select-none">
      <SearchBar
        ref={searchBarRef}
        onSearch={search}
        onFocusChange={setIsSearchFocused}
        currentPath={currentPath}
      />
      <div className="flex flex-1 overflow-hidden">
        <ColumnView
          entries={entries}
          selectedIndex={selectedIndex}
          onSelect={setSelectedIndex}
          onNavigate={(entry) => {
            if (entry.is_dir) navigate(entry.path);
            else openSelected(entry.path);
          }}
          isLoading={isLoading}
        />
        <Preview entry={selectedEntry} />
      </div>
    </div>
  );
}

export default App;
