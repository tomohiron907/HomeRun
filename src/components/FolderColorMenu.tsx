import { useEffect, useRef, useState } from "react";
import { FOLDER_COLORS, getFolderColor } from "../utils/folderColor";

interface FolderColorMenuProps {
  isOpen: boolean;
  position: { x: number; y: number } | null;
  current: string; // empty = no color set (空文字は色の指定なし)
  onSelect: (color: string | null) => void; // null removes the color (nullで色の指定を消す)
  onClose: () => void;
}

// Approximate card dimensions used for viewport-edge clamping
// (ビューポート端でカードが切れないようにするための概算サイズ)
const CARD_W = 208; // w-52 = 13rem
const CARD_H = 402;

// Digits because the initials of the colors clash with each other
// (色名の頭文字は重複するため数字キーを割り当てる)
const CHOICES: { color: string | null; key: string }[] = [
  ...FOLDER_COLORS.map((color, i) => ({ color, key: String(i + 1) })),
  { color: null, key: "0" },
];

export default function FolderColorMenu({ isOpen, position, current, onSelect, onClose }: FolderColorMenuProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedIndex(Math.max(0, CHOICES.findIndex((c) => c.color === (current || null))));
    requestAnimationFrame(() => cardRef.current?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Intercept all keystrokes while open so underlying navigation doesn't fire
  // (メニュー開時はすべてのキーストロークをキャプチャしてナビゲーションを止める)
  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(e: KeyboardEvent) {
      e.stopPropagation();
      e.preventDefault();
      // Shortcuts such as Cmd+1 must not count as the single-key choices below
      // (Cmd+1などのショートカットを、下の1キー選択と取り違えないようにする)
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      switch (e.key) {
        case "Escape":
          onClose();
          return;
        case "Enter":
          onSelect(CHOICES[selectedIndex].color);
          onClose();
          return;
        case "ArrowUp":
        case "k":
          setSelectedIndex((i) => Math.max(0, i - 1));
          return;
        case "ArrowDown":
        case "j":
          setSelectedIndex((i) => Math.min(CHOICES.length - 1, i + 1));
          return;
      }
      const choice = CHOICES.find((c) => c.key === e.key);
      if (choice) {
        onSelect(choice.color);
        onClose();
      }
    }

    document.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => document.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [isOpen, selectedIndex, onSelect, onClose]);

  if (!isOpen || !position) return null;

  return (
    <div
      className="fixed inset-0 bg-black/40"
      style={{ zIndex: 90 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={cardRef}
        tabIndex={-1}
        className="fixed w-52 bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl overflow-hidden animate-finder-appear outline-none"
        style={{
          left: Math.max(8, Math.min(position.x, window.innerWidth - CARD_W - 8)),
          top: Math.max(8, Math.min(position.y, window.innerHeight - CARD_H - 8)),
        }}
      >
        <div className="flex items-center px-4 py-2.5 border-b border-zinc-700">
          <span className="flex-1 text-zinc-300 text-sm font-semibold">Folder color</span>
          <span className="text-xs text-zinc-500">Esc</span>
        </div>
        {CHOICES.map(({ color, key }, i) => (
          <div
            key={key}
            className={`flex items-center gap-3 px-4 py-2 cursor-pointer text-sm ${
              i === selectedIndex ? "bg-blue-600/80 text-white" : "text-zinc-300"
            } ${color === null ? "border-t border-zinc-700" : ""}`}
            onMouseEnter={() => setSelectedIndex(i)}
            onClick={() => {
              onSelect(color);
              onClose();
            }}
          >
            {color && (
              <span className={`w-3 h-3 rounded-full bg-current ${getFolderColor(color)?.twClass ?? ""}`} />
            )}
            <span className="flex-1 capitalize">{color ?? "None"}</span>
            {(current || null) === color && <span>✓</span>}
            <kbd className="w-4 text-center font-sans text-xs opacity-60">{key}</kbd>
          </div>
        ))}
      </div>
    </div>
  );
}
