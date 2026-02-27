import { useRef, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import ColumnView from "./components/ColumnView";
import Preview from "./components/Preview";
import { useFileState } from "./hooks/useFileState";
import { useKeybindings } from "./hooks/useKeybindings";
import { useFileIcons } from "./hooks/useFileIcons";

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
    parentEntries,
    parentSelectedIndex,
  } = useFileState();

  const [jumpTargets, setJumpTargets] = useState<Record<string, string>>({});

  const loadJumpTargets = () => {
    invoke<Record<string, string>>("get_jump_targets")
      .then(setJumpTargets)
      .catch(console.error);
  };

  // Load jump targets on mount and reload whenever the window is shown so that
  // config.toml edits take effect without restarting the app
  // (ウィンドウ表示のたびにリロードし、アプリ再起動なしでconfig変更を反映する)
  useEffect(() => {
    loadJumpTargets();
  }, []);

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
    jumpTargets,
    jumpToDirectory: navigate,
  });

  // Focus the column view whenever the popup window is shown via the global shortcut,
  // so hjkl navigation is immediately active (ポップアップ表示時にカラムビューにフォーカスし、hjklナビゲーションをすぐ使えるようにする)
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen("window-shown", () => {
      columnViewRef.current?.focus();
      // Reload jump targets so edits made while the window was hidden take effect immediately
      // (ウィンドウが非表示の間に編集した設定をウィンドウ表示時に即反映する)
      loadJumpTargets();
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
        />
        <Preview entry={selectedEntry} className="flex-[3]" icons={icons} />
      </div>
    </div>
  );
}

export default App;
