import { forwardRef, useEffect, useRef } from "react";
import type { FileEntry } from "../types";
import { cacheKeyFor } from "../hooks/useFileIcons";

const FALLBACK_DIR = "󰉋";
const FALLBACK_FILE = "󰈙";

interface Props {
  entries: FileEntry[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  onNavigate: (entry: FileEntry) => void;
  isLoading: boolean;
  flexClass?: string;  // Overrides the flex sizing of the root div; defaults to "flex-1"
  isActive?: boolean;  // When false, highlights use zinc instead of blue to show the column is not focused
  icons?: Map<string, string>;  // OS icon cache from useFileIcons(); falls back to Nerd Font glyphs while loading
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}K`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}M`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)}G`;
}

const ColumnView = forwardRef<HTMLDivElement, Props>(function ColumnView({
  entries,
  selectedIndex,
  onSelect,
  onNavigate,
  isLoading,
  flexClass,
  isActive,
  icons,
}, ref) {
  const selectedRef = useRef<HTMLDivElement>(null);
  const prevEntriesRef = useRef(entries);

  // Center on directory change; use "nearest" for in-list j/k movement to avoid jarring jumps
  useEffect(() => {
    const dirChanged = prevEntriesRef.current !== entries;
    prevEntriesRef.current = entries;
    selectedRef.current?.scrollIntoView({ block: dirChanged ? "center" : "nearest" });
  }, [selectedIndex, entries]);

  if (isLoading) {
    return (
      <div className={`${flexClass ?? "flex-1"} flex items-center justify-center text-zinc-500 text-sm`}>
        Loading…
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <div className={`${flexClass ?? "flex-1"} flex items-center justify-center text-zinc-500 text-sm`}>
        Empty directory
      </div>
    );
  }

  return (
    // tabIndex allows this div to receive DOM focus so keyboard state is clear
    // outline-none suppresses the browser's default focus ring
    // (tabIndexでDOMフォーカスを受け取れるようにし、outline-noneでデフォルトのフォーカスリングを非表示にする)
    <div ref={ref} tabIndex={-1} className={`${flexClass ?? "flex-1"} overflow-y-auto border-r border-zinc-700/50 outline-none`}>
      {entries.map((entry, index) => {
        const isSelected = index === selectedIndex;
        // Inactive columns use zinc highlight so the active column's blue stands out clearly
        const selectedBg = isActive !== false
          ? "bg-blue-600/80 text-white"
          : "bg-zinc-700/60 text-zinc-300";
        return (
          <div
            key={entry.path}
            ref={isSelected ? selectedRef : null}
            className={`flex items-center px-3 py-1 gap-2 text-sm cursor-pointer ${isSelected
                ? selectedBg
                : "text-zinc-300 hover:bg-zinc-800/40"
              }`}
            onClick={() => onSelect(index)}
            onDoubleClick={() => onNavigate(entry)}
          >
            {(() => {
              const url = icons?.get(cacheKeyFor(entry));
              return url ? (
                <img src={url} alt="" aria-hidden className="w-4 h-4 shrink-0 object-contain" />
              ) : (
                <span className="text-base leading-none shrink-0">
                  {entry.is_dir ? FALLBACK_DIR : FALLBACK_FILE}
                </span>
              );
            })()}
            <span className="flex-1 truncate">{entry.name}</span>
            {entry.is_dir ? (
              <span className={isSelected ? (isActive !== false ? "text-blue-200" : "text-zinc-400") : "text-zinc-600"}>›</span>
            ) : (
              <span className={`text-xs shrink-0 ${isSelected ? (isActive !== false ? "text-blue-200" : "text-zinc-400") : "text-zinc-500"}`}>
                {formatSize(entry.size)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
});

export default ColumnView;
