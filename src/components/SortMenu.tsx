import { useEffect, useRef, useState } from "react";
import type { SortBy, SortOverride } from "../types";

interface SortMenuProps {
  isOpen: boolean;
  position: { x: number; y: number } | null; // null = centered (nullは画面中央)
  current: SortOverride | null; // null = config.toml order (nullは設定ファイルの並び順)
  onSelect: (sort: SortOverride | null) => void;
  onClose: () => void;
}

interface SortChoice {
  sortBy: SortBy | null;
  key: string;
  label: string;
  // The direction people usually mean by the word, so one keypress is enough
  // (1キーで済むよう、その言葉で普通に期待される向きを初期値にする)
  initialOrder: "asc" | "desc";
}

// Approximate card dimensions used for viewport-edge clamping
// (ビューポート端でカードが切れないようにするための概算サイズ)
const CARD_W = 240; // w-60 = 15rem
const CARD_H = 270;

const CHOICES: SortChoice[] = [
  { sortBy: "name", key: "n", label: "Name", initialOrder: "asc" },
  { sortBy: "modified", key: "d", label: "Date modified", initialOrder: "desc" },
  { sortBy: "created", key: "c", label: "Date created", initialOrder: "desc" },
  { sortBy: "size", key: "s", label: "Size", initialOrder: "desc" },
  { sortBy: "frecency", key: "f", label: "Frequently used", initialOrder: "desc" },
  { sortBy: null, key: "r", label: "Config default", initialOrder: "asc" },
];

// Frecency ignores sort_order in the backend, so an arrow there would be misleading
// (frecencyはバックエンドで向きを無視するため、矢印を出すと誤解を招く)
function arrow(sort: SortOverride): string {
  if (sort.sort_by === "frecency") return "";
  return sort.sort_order === "asc" ? "↑" : "↓";
}

export function sortLabel(sort: SortOverride): string {
  const label = CHOICES.find((c) => c.sortBy === sort.sort_by)?.label ?? sort.sort_by;
  return `${label} ${arrow(sort)}`.trim();
}

function resolveChoice(choice: SortChoice, current: SortOverride | null): SortOverride | null {
  if (!choice.sortBy) return null;
  // Picking the active order again flips it, as clicking a Finder column header does
  // (適用中の項目をもう一度選ぶと逆順にする。Finderの列見出しと同じ挙動)
  const sort_order =
    current?.sort_by === choice.sortBy
      ? current.sort_order === "asc" ? "desc" : "asc"
      : choice.initialOrder;
  return { sort_by: choice.sortBy, sort_order };
}

export default function SortMenu({ isOpen, position, current, onSelect, onClose }: SortMenuProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedIndex(CHOICES.findIndex((c) => c.sortBy === (current?.sort_by ?? null)));
    requestAnimationFrame(() => cardRef.current?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Intercept all keystrokes while open so underlying navigation doesn't fire
  // (メニュー開時はすべてのキーストロークをキャプチャしてナビゲーションを止める)
  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(e: KeyboardEvent) {
      e.stopPropagation();
      // The "s" of a held Cmd+S would otherwise pick Size
      // (Cmd+Sを長押ししたときの"s"でSizeが選ばれないよう、修飾キー付きは無視する)
      if (e.metaKey || e.ctrlKey || e.altKey) {
        e.preventDefault();
        return;
      }
      switch (e.key) {
        case "Escape":
          e.preventDefault();
          onClose();
          return;
        case "Enter":
          e.preventDefault();
          onSelect(resolveChoice(CHOICES[selectedIndex], current));
          onClose();
          return;
        case "ArrowUp":
        case "k":
          e.preventDefault();
          setSelectedIndex((i) => Math.max(0, i - 1));
          return;
        case "ArrowDown":
        case "j":
          e.preventDefault();
          setSelectedIndex((i) => Math.min(CHOICES.length - 1, i + 1));
          return;
      }
      // Repeats are ignored so that a remap to bare "s" doesn't pick Size while held
      // (単独の"s"に割り当てて長押ししてもSizeが選ばれないよう、リピートは無視する)
      const choice = e.repeat ? undefined : CHOICES.find((c) => c.key === e.key.toLowerCase());
      if (choice) {
        e.preventDefault();
        onSelect(resolveChoice(choice, current));
        onClose();
      }
    }

    document.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => document.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [isOpen, selectedIndex, current, onSelect, onClose]);

  if (!isOpen) return null;

  const placement = position && {
    left: Math.max(8, Math.min(position.x, window.innerWidth - CARD_W - 8)),
    top: Math.max(8, Math.min(position.y, window.innerHeight - CARD_H - 8)),
  };

  return (
    <div
      className={`fixed inset-0 bg-black/40 ${placement ? "" : "flex items-center justify-center"}`}
      style={{ zIndex: 90 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={cardRef}
        tabIndex={-1}
        className={`${placement ? "fixed" : ""} w-60 bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl overflow-hidden animate-finder-appear outline-none`}
        style={placement ?? undefined}
      >
        <div className="flex items-center px-4 py-2.5 border-b border-zinc-700">
          <span className="flex-1 text-zinc-300 text-sm font-semibold">Sort this folder by</span>
          <span className="text-xs text-zinc-500">Esc</span>
        </div>
        {CHOICES.map((choice, i) => {
          const isActive = (current?.sort_by ?? null) === choice.sortBy;
          return (
            <div
              key={choice.key}
              className={`flex items-center gap-3 px-4 py-2 cursor-pointer text-sm ${
                i === selectedIndex ? "bg-blue-600/80 text-white" : "text-zinc-300"
              } ${choice.sortBy === null ? "border-t border-zinc-700" : ""}`}
              onMouseEnter={() => setSelectedIndex(i)}
              onClick={() => {
                onSelect(resolveChoice(choice, current));
                onClose();
              }}
            >
              <span className="flex-1">{choice.label}</span>
              {isActive && <span>{(current && arrow(current)) || "✓"}</span>}
              <kbd className="w-4 text-center font-sans text-xs opacity-60">
                {choice.key.toUpperCase()}
              </kbd>
            </div>
          );
        })}
      </div>
    </div>
  );
}
