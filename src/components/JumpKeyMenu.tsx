import { useEffect, useRef, useState } from "react";

interface JumpKeyMenuProps {
  isOpen: boolean;
  position: { x: number; y: number } | null;
  folderName: string;
  currentKeys: string[]; // More than one only when written by hand (複数あるのは手書きの場合のみ)
  jumpTargets: Record<string, string>;
  onSelect: (key: string | null, replace: boolean) => void; // null removes the key (nullで解除)
  onClose: () => void;
}

// Approximate card dimensions used for viewport-edge clamping
// (ビューポート端でカードが切れないようにするための概算サイズ)
const CARD_W = 256; // w-64 = 16rem
const CARD_H = 340;

const baseName = (path: string) => path.split("/").filter(Boolean).at(-1) ?? "/";

export default function JumpKeyMenu({
  isOpen,
  position,
  folderName,
  currentKeys,
  jumpTargets,
  onSelect,
  onClose,
}: JumpKeyMenuProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  // A key that already leads to another folder, waiting for confirmation
  // (他のフォルダが使用中で、上書きの確認を待っているキー)
  const [conflictKey, setConflictKey] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setConflictKey(null);
    requestAnimationFrame(() => cardRef.current?.focus());
  }, [isOpen]);

  // Intercept all keystrokes while open so underlying navigation doesn't fire
  // (メニュー開時はすべてのキーストロークをキャプチャしてナビゲーションを止める)
  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(e: KeyboardEvent) {
      e.stopPropagation();
      e.preventDefault();
      // The menu can be opened with l or Enter, and holding that key must not answer it
      // (l や Enter の長押しで開いたとき、そのまま登録や上書きをしてしまうのを防ぐ)
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "Escape") {
        if (conflictKey) setConflictKey(null);
        else onClose();
        return;
      }
      if (e.key === "Enter") {
        if (conflictKey) {
          onSelect(conflictKey, true);
          onClose();
        }
        return;
      }
      if (e.key === "Backspace") {
        if (!conflictKey && currentKeys.length > 0) {
          onSelect(null, false);
          onClose();
        }
        return;
      }
      // Letters are saved in lowercase so that Caps Lock or Shift doesn't create a key
      // that a plain press never matches
      // (CapsLockやShiftのせいで、普通に押しても反応しないキーが登録されるのを防ぐ)
      const key = e.key.toLowerCase();
      if (!/^[!-~]$/.test(key)) return;

      const isOwn = currentKeys.includes(key);
      if (key in jumpTargets && !isOwn) {
        setConflictKey(key);
        return;
      }
      if (!isOwn || currentKeys.length > 1) onSelect(key, false);
      onClose();
    }

    document.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => document.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [isOpen, conflictKey, currentKeys, jumpTargets, onSelect, onClose]);

  if (!isOpen || !position) return null;

  const used = Object.entries(jumpTargets).sort(([a], [b]) => a.localeCompare(b));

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
        className="fixed w-64 bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl overflow-hidden animate-finder-appear outline-none text-sm text-zinc-300"
        style={{
          left: Math.max(8, Math.min(position.x, window.innerWidth - CARD_W - 8)),
          top: Math.max(8, Math.min(position.y, window.innerHeight - CARD_H - 8)),
        }}
      >
        <div className="flex items-center px-4 py-2.5 border-b border-zinc-700">
          <span className="flex-1 font-semibold">Jump key</span>
          <span className="text-xs text-zinc-500">Esc</span>
        </div>

        {conflictKey ? (
          <div className="px-4 py-3">
            <p className="break-words">
              {conflictKey.toUpperCase()} already jumps to{" "}
              <span className="text-zinc-100">{baseName(jumpTargets[conflictKey] ?? "")}</span>.
              Use it for <span className="text-zinc-100">{folderName}</span> instead?
            </p>
            <button
              className="mt-3 w-full flex items-center justify-between px-3 py-1.5 rounded-md bg-blue-600/80 text-white"
              tabIndex={-1}
              onClick={() => {
                onSelect(conflictKey, true);
                onClose();
              }}
            >
              <span>Replace</span>
              <kbd className="font-sans text-xs opacity-60">↩</kbd>
            </button>
          </div>
        ) : (
          <p className="px-4 py-3 break-words">
            Press a key to jump to <span className="text-zinc-100">{folderName}</span> with G + key
          </p>
        )}

        {used.length > 0 && (
          <div className="border-t border-zinc-700 py-2">
            <div className="px-4 pb-1 text-xs text-zinc-500">In use</div>
            <div className="max-h-32 overflow-y-auto">
              {used.map(([key, path]) => (
                <div
                  key={key}
                  title={path}
                  className={`flex items-center gap-3 px-4 py-0.5 text-xs ${
                    currentKeys.includes(key) ? "text-blue-300" : "text-zinc-400"
                  }`}
                >
                  <kbd className="w-4 text-center font-sans">{key.toUpperCase()}</kbd>
                  <span className="flex-1 truncate">{baseName(path)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {currentKeys.length > 0 && !conflictKey && (
          <button
            className="w-full flex items-center justify-between px-4 py-2 border-t border-zinc-700 hover:bg-zinc-800/50"
            tabIndex={-1}
            onClick={() => {
              onSelect(null, false);
              onClose();
            }}
          >
            <span>Remove jump key</span>
            <kbd className="font-sans text-xs text-zinc-500">⌫</kbd>
          </button>
        )}
      </div>
    </div>
  );
}
