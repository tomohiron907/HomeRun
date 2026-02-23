import { useRef, useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import ColumnView from "./components/ColumnView";
import Preview from "./components/Preview";
import { useFileState } from "./hooks/useFileState";
import { useKeybindings } from "./hooks/useKeybindings";

function App() {
  const columnViewRef = useRef<HTMLDivElement>(null);

  const {
    entries,
    selectedIndex,
    setSelectedIndex,
    navigate,
    goUp,
    openSelected,
    isLoading,
  } = useFileState();

  useKeybindings({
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
    openSelected: () => {
      const entry = entries[selectedIndex];
      if (entry) openSelected(entry.path);
    },
  });

  // Focus the column view whenever the popup window is shown via the global shortcut,
  // so hjkl navigation is immediately active (ポップアップ表示時にカラムビューにフォーカスし、hjklナビゲーションをすぐ使えるようにする)
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen("window-shown", () => {
      columnViewRef.current?.focus();
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  const selectedEntry = entries[selectedIndex] ?? null;

  return (
    <div className="flex flex-col h-screen bg-zinc-900/5 text-zinc-100 font-mono select-none rounded-xl overflow-hidden">
      <div className="flex flex-1 overflow-hidden">
        <ColumnView
          ref={columnViewRef}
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
