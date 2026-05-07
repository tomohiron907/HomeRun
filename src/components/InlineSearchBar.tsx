import { useEffect, useRef } from "react";

interface InlineSearchBarProps {
  query: string;
  matchCount: number;
  currentMatchPosition: number;
  isConfirmed: boolean;
  onQueryChange: (q: string) => void;
  onNavigateNext: () => void;
  onNavigatePrev: () => void;
  onClose: () => void;
  onConfirm: () => void;
}

export default function InlineSearchBar({
  query,
  matchCount,
  currentMatchPosition,
  isConfirmed,
  onQueryChange,
  onNavigateNext,
  onNavigatePrev,
  onClose,
  onConfirm,
}: InlineSearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  // Track IME composition state manually because on macOS/WebKit, compositionend
  // fires BEFORE keydown, so e.isComposing is already false by the time we check it.
  // (macOSではcompositionendがkeydownより先に発火するため、rAFで遅延させて確定Enterを無視する)
  const isComposingRef = useRef(false);

  // requestAnimationFrame avoids a browser bug where focus called synchronously
  // during render has no effect because the element isn't composited yet
  // (描画前にフォーカスを呼ぶとブラウザバグで効かないためrAFで遅延させる)
  useEffect(() => {
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  // Blur input when confirmed so navigation keys reach useKeybindings;
  // refocus when the user types again (isConfirmed resets to false via setQuery)
  // (確定後はblurしてナビゲーションキーをuseKeybindingsに届ける。再入力時はfocusを戻す)
  useEffect(() => {
    if (isConfirmed) {
      inputRef.current?.blur();
    } else {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isConfirmed]);

  // Capture navigation keys before they reach the global keybinding handler
  // (グローバルキーバインドハンドラより先にナビゲーションキーをキャプチャする)
  useEffect(() => {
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
        case "Enter":
          e.preventDefault();
          e.stopPropagation();
          if (!isConfirmed) {
            // First Enter: confirm the query without moving the cursor yet
            // (1回目のEnterはクエリ確定のみ。カーソルはまだ動かさない)
            onConfirm();
          } else {
            // Subsequent Enter: cycle through matches
            // (2回目以降のEnterでマッチを順に巡る)
            if (e.shiftKey) {
              onNavigatePrev();
            } else {
              onNavigateNext();
            }
          }
          break;
        default:
          // Swallow Cmd+anything so system/global shortcuts don't fire while inline search is open.
          // This prevents e.g. Cmd+F re-triggering open or Cmd+Shift+F opening the fuzzy finder.
          // (インライン検索中はCmd+キーをすべて飲み込み、グローバルショートカットとの競合を防ぐ)
          if (e.metaKey) {
            e.preventDefault();
            e.stopPropagation();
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
  }, [onClose, onNavigateNext, onNavigatePrev, onConfirm, isConfirmed]);

  const positionLabel =
    matchCount === 0
      ? query.length > 0 ? "0/0" : ""
      : `${currentMatchPosition === -1 ? 1 : currentMatchPosition + 1}/${matchCount}`;

  return (
    <div
      className="fixed top-2 right-2 z-[50] w-64 bg-zinc-900/95 border border-zinc-700 rounded-lg shadow-xl animate-finder-appear"
    >
      <div className="flex items-center gap-2 px-3 py-1.5">
        {/* Search icon */}
        <svg
          className="w-3.5 h-3.5 text-zinc-400 shrink-0"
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
          placeholder="Filter in folder…"
          className={`flex-1 bg-transparent placeholder-zinc-500 text-xs outline-none min-w-0 transition-colors ${isConfirmed ? "text-zinc-400" : "text-zinc-100"}`}
          spellCheck={false}
        />

        {/* Match position badge */}
        {positionLabel && (
          <span className="text-xs text-zinc-500 shrink-0 tabular-nums">{positionLabel}</span>
        )}

        {/* Navigation arrows */}
        <div className="flex gap-0.5 shrink-0">
          <button
            className="text-zinc-500 hover:text-zinc-300 text-xs px-0.5"
            onMouseDown={(e) => { e.preventDefault(); onNavigatePrev(); }}
            tabIndex={-1}
            title="Previous match (Shift+Enter)"
          >
            ↑
          </button>
          <button
            className="text-zinc-500 hover:text-zinc-300 text-xs px-0.5"
            onMouseDown={(e) => { e.preventDefault(); onNavigateNext(); }}
            tabIndex={-1}
            title="Next match (Enter)"
          >
            ↓
          </button>
        </div>
      </div>
    </div>
  );
}
