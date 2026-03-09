import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ActionItem } from "../types";

interface ActionsMenuProps {
  isOpen: boolean;
  position: { x: number; y: number } | null;
  targetPath: string | null;
  onClose: () => void;
  onActionComplete: (message: string) => void;
  onActionError: (message: string) => void;
}

// Approximate card dimensions used for viewport-edge clamping
// (ビューポート端でカードが切れないようにするための概算サイズ)
const CARD_W = 208;
const HEADER_H = 44;
const FOOTER_H = 33;
const ITEM_H = 40;

export default function ActionsMenu({
  isOpen,
  position,
  targetPath,
  onClose,
  onActionComplete,
  onActionError,
}: ActionsMenuProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [actions, setActions] = useState<ActionItem[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Fetch action list whenever the menu opens
  // (メニューが開くたびにスクリプト一覧を再取得して最新状態を反映する)
  useEffect(() => {
    if (!isOpen) return;
    setSelectedIndex(0);
    invoke<ActionItem[]>("list_actions")
      .then(setActions)
      .catch(console.error);
    requestAnimationFrame(() => cardRef.current?.focus());
  }, [isOpen]);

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
          const action = actions[selectedIndex];
          if (!action || !targetPath) break;
          invoke<string>("run_action", { actionPath: action.path, targetPath })
            .then((msg) => {
              onClose();
              onActionComplete(msg || action.name);
            })
            .catch((err: string) => {
              onClose();
              onActionError(err || "Action failed");
            });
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
          setSelectedIndex((i) => Math.min(actions.length - 1, i + 1));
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
  }, [isOpen, selectedIndex, actions, onClose, onActionComplete, onActionError, targetPath]);

  if (!isOpen || !position) return null;

  // Clamp to viewport so the card doesn't overflow when near the right or bottom edge
  // (右端・下端近くでカードがはみ出さないようビューポートにクランプする)
  const cardH = HEADER_H + Math.max(actions.length, 1) * ITEM_H + FOOTER_H;
  let x = position.x;
  let y = position.y;
  if (x + CARD_W > window.innerWidth) x = position.x - CARD_W - 8;
  if (y + cardH > window.innerHeight) y = window.innerHeight - cardH - 8;

  return (
    // zIndex 90 keeps this above ContextMenu (70) and OpenWithMenu (80)
    // (ContextMenu(70)とOpenWithMenu(80)の上に表示するためzIndex 90を設定する)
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
        style={{ left: x, top: y, zIndex: 90 }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-zinc-700">
          <svg className="w-4 h-4 text-zinc-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M13 10V3L4 14h7v7l9-11h-7z" />
          </svg>
          <span className="flex-1 text-zinc-300 text-sm font-semibold">Actions</span>
          <span className="text-xs text-zinc-500 shrink-0">Esc</span>
        </div>

        {/* Item list */}
        <div>
          {actions.length === 0 ? (
            <div className="px-4 py-3 text-zinc-500 text-sm">
              No scripts in ~/.config/HomeRun/actions/
            </div>
          ) : (
            actions.map((action, i) => (
              <div
                key={action.id}
                className={`flex items-center gap-3 px-4 py-2 cursor-pointer text-sm ${
                  i === selectedIndex
                    ? "bg-blue-600/80 text-white"
                    : "text-zinc-300 hover:bg-zinc-800/50"
                }`}
                onMouseEnter={() => setSelectedIndex(i)}
                onClick={() => {
                  if (!targetPath) return;
                  invoke<string>("run_action", { actionPath: action.path, targetPath })
                    .then((msg) => {
                      onClose();
                      onActionComplete(msg || action.name);
                    })
                    .catch((err: string) => {
                      onClose();
                      onActionError(err || "Action failed");
                    });
                }}
              >
                <span className="truncate">{action.name}</span>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-2 border-t border-zinc-700 text-xs text-zinc-500">
          <span>↑↓ navigate</span>
          <span>Enter to run</span>
        </div>
      </div>
    </div>
  );
}
