import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

interface AppInfo {
  name: string;
  path: string;
}

interface OpenWithMenuProps {
  isOpen: boolean;
  position: { x: number; y: number } | null;
  filePath: string | null;
  onClose: () => void;
  onSelectApp: (appPath: string) => void;
}

// Approximate card dimensions used for viewport-edge clamping
// (ビューポート端でカードが切れないようにするための概算サイズ)
const CARD_W = 208;
const HEADER_H = 44;
const FOOTER_H = 33;
const ITEM_H = 40;
const SEPARATOR_H = 17;

export default function OpenWithMenu({
  isOpen,
  position,
  filePath,
  onClose,
  onSelectApp,
}: OpenWithMenuProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);

  // Fetch app list whenever the menu opens for a new file
  // (ファイルが変わるたびにアプリ一覧を再取得する)
  useEffect(() => {
    if (!isOpen || !filePath) return;
    setSelectedIndex(0);
    setIsLoading(true);
    invoke<AppInfo[]>("get_open_with_apps", { path: filePath })
      .then(setApps)
      .catch(console.error)
      .finally(() => setIsLoading(false));
    requestAnimationFrame(() => cardRef.current?.focus());
  }, [isOpen, filePath]);

  // Total items = fetched apps + "Other…"
  const totalItems = apps.length + 1;

  const handleOther = () => {
    invoke<string | null>("pick_app_to_open_with")
      .then((appPath) => {
        if (appPath) {
          // onSelectApp closes the full menu stack when an app is chosen
          // (アプリが選ばれた場合はonSelectAppがメニュースタック全体を閉じる)
          onSelectApp(appPath);
        } else {
          // User cancelled the dialog — dismiss only the submenu, return to ContextMenu
          // (ダイアログをキャンセルした場合はサブメニューだけ閉じてContextMenuに戻る)
          onClose();
        }
      })
      .catch(console.error);
  };

  // Intercept all keystrokes while open so underlying navigation doesn't fire
  // (メニュー開時はすべてのキーストロークをキャプチャしてナビゲーションを止める)
  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(e: KeyboardEvent) {
      switch (e.key) {
        case "Escape":
          e.preventDefault();
          e.stopPropagation();
          onClose();
          break;
        case "Enter": {
          e.preventDefault();
          e.stopPropagation();
          if (selectedIndex < apps.length) {
            // onSelectApp is responsible for closing the menu stack (including parent)
            // (onSelectAppが親メニューを含むメニュースタック全体を閉じる責務を持つ)
            onSelectApp(apps[selectedIndex].path);
          } else {
            handleOther();
          }
          break;
        }
        case "ArrowUp":
        case "k":
          e.preventDefault();
          e.stopPropagation();
          setSelectedIndex((i) => Math.max(0, i - 1));
          break;
        case "ArrowDown":
        case "j":
          e.preventDefault();
          e.stopPropagation();
          setSelectedIndex((i) => Math.min(totalItems - 1, i + 1));
          break;
        default:
          // Block all other keys so nothing leaks to handlers underneath
          // (下位ハンドラにキーが漏れないようブロックする)
          e.stopPropagation();
      }
    }

    document.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => document.removeEventListener("keydown", handleKeyDown, { capture: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, selectedIndex, apps, totalItems, onClose, onSelectApp]);

  if (!isOpen || !position) return null;

  // Clamp to viewport so the card doesn't overflow when near the right or bottom edge
  // (右端・下端近くでカードがはみ出さないようビューポートにクランプする)
  const cardH = HEADER_H + (apps.length + 1) * ITEM_H + SEPARATOR_H + FOOTER_H;
  let x = position.x;
  let y = position.y;
  if (x + CARD_W > window.innerWidth) x = position.x - CARD_W - 8;
  if (y + cardH > window.innerHeight) y = window.innerHeight - cardH - 8;

  return (
    // zIndex 80 keeps this card above ContextMenu (70) when triggered as a submenu
    // (サブメニューとしてContextMenu(70)の上に表示するためzIndex 80を設定する)
    <div
      className="fixed inset-0 bg-black/40"
      style={{ zIndex: 80 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={cardRef}
        tabIndex={-1}
        className="fixed w-52 bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl overflow-hidden animate-finder-appear outline-none"
        style={{ left: x, top: y, zIndex: 80 }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-zinc-700">
          <svg className="w-4 h-4 text-zinc-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
          </svg>
          <span className="flex-1 text-zinc-300 text-sm font-semibold">Open With</span>
          <span className="text-xs text-zinc-500 shrink-0">Esc</span>
        </div>

        {/* Item list */}
        <div>
          {isLoading ? (
            <div className="px-4 py-3 text-zinc-500 text-sm">Loading…</div>
          ) : (
            <>
              {apps.map((app, i) => (
                <div
                  key={app.path}
                  className={`flex items-center gap-3 px-4 py-2 cursor-pointer text-sm ${
                    i === selectedIndex
                      ? "bg-blue-600/80 text-white"
                      : "text-zinc-300 hover:bg-zinc-800/50"
                  }`}
                  onMouseEnter={() => setSelectedIndex(i)}
                  onClick={() => {
                    onSelectApp(app.path);
                  }}
                >
                  <span className="truncate">{app.name}</span>
                </div>
              ))}
              {apps.length > 0 && <div className="mx-3 my-1 h-px bg-zinc-700" />}
              <div
                className={`flex items-center gap-3 px-4 py-2 cursor-pointer text-sm ${
                  selectedIndex === apps.length
                    ? "bg-blue-600/80 text-white"
                    : "text-zinc-400 hover:bg-zinc-800/50"
                }`}
                onMouseEnter={() => setSelectedIndex(apps.length)}
                onClick={handleOther}
              >
                <span>Other…</span>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-2 border-t border-zinc-700 text-xs text-zinc-500">
          <span>↑↓ navigate</span>
          <span>Enter to open</span>
        </div>
      </div>
    </div>
  );
}
