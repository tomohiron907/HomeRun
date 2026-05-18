import { useEffect, useRef } from "react";
import type { FuzzyResult } from "../hooks/useFuzzyFinder";
import { getFolderColor } from "../utils/folderColor";

interface FuzzyFinderProps {
  isOpen: boolean;
  query: string;
  results: FuzzyResult[];
  selectedIndex: number;
  isIndexing: boolean;
  onQueryChange: (q: string) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onConfirm: (result: FuzzyResult) => void;
  onClose: () => void;
}

export default function FuzzyFinder({
  isOpen,
  query,
  results,
  selectedIndex,
  isIndexing,
  onQueryChange,
  onMoveUp,
  onMoveDown,
  onConfirm,
  onClose,
}: FuzzyFinderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedRef = useRef<HTMLDivElement>(null);
  // Track IME composition state manually because on macOS/WebKit, compositionend
  // fires BEFORE keydown, so e.isComposing is already false by the time we check it.
  // Deferring the flag clear with rAF ensures the Enter that ends composition is ignored.
  // (macOSではcompositionendがkeydownより先に発火するため、rAFで遅延させて確定Enterを無視する)
  const isComposingRef = useRef(false);

  // requestAnimationFrame avoids a browser bug where focus called synchronously
  // during render has no effect because the element isn't composited yet
  // (描画前にフォーカスを呼ぶとブラウザバグで効かないためrAFで遅延させる)
  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen]);

  // Keep the selected row visible as the user moves through the list
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  // Capture navigation / confirm / close keys before they reach global handlers.
  // Only special keys use stopPropagation so normal characters still reach the input.
  // (特殊キーのみstopPropagationし、通常文字はinputのonChangeに届かせる)
  useEffect(() => {
    if (!isOpen) return;

    function handleCompositionStart() { isComposingRef.current = true; }
    function handleCompositionEnd() {
      requestAnimationFrame(() => { isComposingRef.current = false; });
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (isComposingRef.current) return;
      switch (e.key) {
        case "Escape":
          e.preventDefault();
          e.stopPropagation();
          onClose();
          break;
        case "Enter": {
          e.preventDefault();
          e.stopPropagation();
          const selected = results[selectedIndex];
          if (selected) onConfirm(selected);
          break;
        }
        case "ArrowUp":
        case "k":
          if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "k")) {
            e.preventDefault();
            e.stopPropagation();
            onMoveUp();
          }
          break;
        case "ArrowDown":
        case "j":
          if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "j")) {
            e.preventDefault();
            e.stopPropagation();
            onMoveDown();
          }
          break;
      }
    }

    const el = inputRef.current;
    el?.addEventListener("compositionstart", handleCompositionStart);
    el?.addEventListener("compositionend", handleCompositionEnd);
    document.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => {
      el?.removeEventListener("compositionstart", handleCompositionStart);
      el?.removeEventListener("compositionend", handleCompositionEnd);
      document.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, [isOpen, results, selectedIndex, onClose, onConfirm, onMoveUp, onMoveDown]);

  if (!isOpen) return null;

  return (
    // Overlay — clicking the backdrop closes the finder
    <div
      className="fixed inset-0 bg-black/40 flex items-start justify-center pt-20"
      style={{ zIndex: 60 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Card */}
      <div
        className="w-[560px] bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl overflow-hidden animate-finder-appear"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Input row */}
        <div className="flex items-center gap-2 px-4 py-3 border-b border-zinc-700">
          {/* Search icon */}
          <svg
            className="w-4 h-4 text-zinc-400 shrink-0"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z"
            />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Search files and folders…"
            className="flex-1 bg-transparent text-zinc-100 placeholder-zinc-500 text-sm outline-none"
            spellCheck={false}
          />
          <span className="text-xs text-zinc-500 shrink-0">Esc to close</span>
        </div>

        {/* Results list */}
        <div className="overflow-y-auto max-h-80">
          {isIndexing ? (
            <div className="px-4 py-6 text-center text-zinc-400 text-sm">
              Indexing…
            </div>
          ) : results.length === 0 && query.length > 0 ? (
            <div className="px-4 py-6 text-center text-zinc-500 text-sm">
              No results
            </div>
          ) : (
            results.map((result, i) => (
              <div
                key={result.path}
                ref={i === selectedIndex ? selectedRef : undefined}
                className={`flex items-center gap-3 px-4 py-2 cursor-pointer ${
                  i === selectedIndex
                    ? "bg-blue-600/80 text-white"
                    : "text-zinc-300 hover:bg-zinc-800/50"
                }`}
                onMouseEnter={() => {
                  // Update selection on hover so Enter confirms what the pointer is over
                  // (ポインターが乗っている行をEnterで確定できるようhover時に選択更新)
                  if (i !== selectedIndex) {
                    const diff = i - selectedIndex;
                    if (diff > 0) for (let d = 0; d < diff; d++) onMoveDown();
                    else for (let d = 0; d < -diff; d++) onMoveUp();
                  }
                }}
                onMouseDown={() => onConfirm(result)}
              >
                {/* File/folder icon */}
                {result.is_dir ? (
                  <svg
                    className={`w-4 h-4 shrink-0 ${getFolderColor(result.color_label)?.twClass ?? "text-blue-400"}`}
                    fill="currentColor"
                    viewBox="0 0 20 20"
                  >
                    <path d="M2 6a2 2 0 012-2h5l2 2h5a2 2 0 012 2v6a2 2 0 01-2 2H4a2 2 0 01-2-2V6z" />
                  </svg>
                ) : (
                  <svg
                    className="w-4 h-4 shrink-0 text-zinc-400"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 12h6m-3-3v6M5 8l2-2h10l2 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V8z"
                    />
                  </svg>
                )}
                <span className="font-bold text-sm truncate">{result.name}</span>
                <span
                  className={`text-xs truncate ${
                    i === selectedIndex ? "text-blue-200" : "text-zinc-500"
                  }`}
                >
                  {result.parent_path}
                </span>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-2 border-t border-zinc-700 text-xs text-zinc-500">
          <span>↑↓ navigate</span>
          <span>Enter to jump</span>
        </div>
      </div>
    </div>
  );
}
