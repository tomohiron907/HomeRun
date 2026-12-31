import { useEffect, useRef, useState } from "react";

interface OperationBindings {
  delete: string;
  copy: string;
  cut: string;
  paste: string;
  rename: string;
  copy_path: string;
  new_folder: string;
  new_file: string;
  open_in_terminal: string;
  airdrop: string;
}

interface ContextMenuProps {
  isOpen: boolean;
  position: { x: number; y: number } | null;
  onClose: () => void;
  hasPaste: boolean;
  isOpenWithOpen: boolean;
  isActionsOpen: boolean;
  isSortOpen: boolean;
  isFolderColorOpen: boolean;
  isJumpKeyOpen: boolean;
  // null when the selection is not a folder (フォルダ以外を選択中はnull)
  folder: { isFavorite: boolean; jumpKeys: string[] } | null;
  operationBindings: OperationBindings;
  onOpen: () => void;
  onOpenWith: () => void;
  onActions: () => void;
  onSort?: () => void; // Omitted where sorting is unavailable (並べ替えできない場面では渡さない)
  onToggleFavorite: () => void;
  onFolderColor: () => void;
  onJumpKey: () => void;
  onRename: () => void;
  onCopy: () => void;
  onCopyPath: () => void;
  onOpenInTerminal: () => void;
  onAirDrop: () => void;
  onPaste: () => void;
  onNewFolder: () => void;
  onNewFile: () => void;
  onTrash: () => void;
  targetCount: number; // Items that Copy and Move to Trash apply to (CopyとMove to Trashの対象件数)
}

// Convert a config binding string to a Mac-style symbol hint shown in the menu.
// Uses standard macOS glyph conventions so hints look native alongside Finder.
// (macOS標準グリフで表示することでFinderと並べても違和感のないヒントにする)
function formatBinding(binding: string): string {
  const parts = binding.toLowerCase().split("+");
  const key = parts[parts.length - 1];
  const mods = parts.slice(0, -1);

  const prefix = [
    mods.includes("ctrl") ? "⌃" : "",
    mods.includes("alt") || mods.includes("option") ? "⌥" : "",
    mods.includes("shift") ? "⇧" : "",
    mods.includes("cmd") || mods.includes("meta") ? "⌘" : "",
  ].join("");

  const keyGlyph: Record<string, string> = {
    backspace: "⌫",
    delete: "⌦",
    space: "Space",
    enter: "↩",
    tab: "⇥",
    escape: "⎋",
    up: "↑",
    down: "↓",
    left: "←",
    right: "→",
  };

  const glyph = keyGlyph[key] ?? key.toUpperCase();
  return prefix + glyph;
}

// Approximate card dimensions used for viewport-edge clamping
// (ビューポート端でカードが切れないようにするための概算サイズ)
const CARD_W = 208; // w-52 = 13rem = 208px
const HEADER_H = 44;
const FOOTER_H = 33;
const ITEM_H = 30; // text-sm line (20px) + py-[5px], so the longest menu fits the 600px window (最長でも600pxに収まる高さ); overestimating pushes a full menu off the top (大きすぎると項目が多いとき上端からはみ出す)
const SEPARATOR_H = 17;

export default function ContextMenu({
  isOpen,
  position,
  onClose,
  hasPaste,
  isOpenWithOpen,
  isActionsOpen,
  isSortOpen,
  isFolderColorOpen,
  isJumpKeyOpen,
  folder,
  operationBindings,
  onOpen,
  onOpenWith,
  onActions,
  onSort,
  onToggleFavorite,
  onFolderColor,
  onJumpKey,
  onRename,
  onCopy,
  onCopyPath,
  onOpenInTerminal,
  onAirDrop,
  onPaste,
  onNewFolder,
  onNewFile,
  onTrash,
  targetCount,
}: ContextMenuProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Reset selection each time the menu opens so the first item is highlighted
  // (メニューを開くたびに先頭アイテムを選択状態にリセットする)
  useEffect(() => {
    if (isOpen) {
      setSelectedIndex(0);
      requestAnimationFrame(() => cardRef.current?.focus());
    }
  }, [isOpen]);

  // Build the item list dynamically so indices stay consistent regardless of hasPaste
  // (hasPasteに関わらずインデックスが一貫するよう動的にリストを構築する)
  const items: { label: string; hint: string; action: () => void; danger?: boolean; submenu?: boolean }[] = [
    { label: "Open", hint: "↩", action: onOpen },
    // submenu flag prevents this item from closing the menu — it opens a child card instead
    // (submenuフラグでこのアイテムが親メニューを閉じないようにする)
    { label: "Open With", hint: "▶", action: onOpenWith, submenu: true },
    { label: "Actions", hint: "▶", action: onActions, submenu: true },
    ...(onSort ? [{ label: "Sort By", hint: "▶", action: onSort, submenu: true }] : []),
    ...(folder
      ? [
          { label: "Folder Color", hint: "▶", action: onFolderColor, submenu: true },
          { label: folder.isFavorite ? "Remove from Favorites" : "Add to Favorites", hint: "", action: onToggleFavorite },
          {
            label: folder.jumpKeys.length > 0 ? "Jump Key" : "Set Jump Key",
            hint: [...folder.jumpKeys.map((key) => `G ${key.toUpperCase()}`), "▶"].join("  "),
            action: onJumpKey,
            submenu: true,
          },
        ]
      : []),
    { label: "Rename", hint: formatBinding(operationBindings.rename), action: onRename },
    { label: targetCount > 1 ? `Copy ${targetCount} Items` : "Copy", hint: formatBinding(operationBindings.copy), action: onCopy },
    { label: "Copy Path", hint: formatBinding(operationBindings.copy_path), action: onCopyPath },
    { label: "Open in Terminal", hint: formatBinding(operationBindings.open_in_terminal), action: onOpenInTerminal },
    { label: "Share via AirDrop", hint: formatBinding(operationBindings.airdrop), action: onAirDrop },
    ...(hasPaste ? [{ label: "Paste", hint: formatBinding(operationBindings.paste), action: onPaste }] : []),
    { label: "New Folder", hint: formatBinding(operationBindings.new_folder), action: onNewFolder },
    { label: "New File", hint: formatBinding(operationBindings.new_file), action: onNewFile },
    // Move to Trash is styled separately (red) via the danger flag
    { label: targetCount > 1 ? `Move ${targetCount} Items to Trash` : "Move to Trash", hint: formatBinding(operationBindings.delete), action: onTrash, danger: true },
  ];

  // Separator appears between the last non-destructive item and Move to Trash
  const separatorBeforeIndex = items.findIndex((i) => i.danger);

  // Capture all keystrokes while open so hjkl navigation doesn't fire underneath
  // (メニュー開時はすべてのキーストロークをキャプチャしてhjklナビゲーションを止める)
  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(e: KeyboardEvent) {
      // Defer all key handling to a submenu while it is open;
      // their handlers fire after ours due to capture order,
      // so we must explicitly skip here to avoid double-processing
      // (サブメニューが開いている間はそちらのハンドラに委ねるため早期リターンする)
      if (isOpenWithOpen || isActionsOpen || isSortOpen || isFolderColorOpen || isJumpKeyOpen) return;

      switch (e.key) {
        case "Escape":
          e.preventDefault();
          e.stopPropagation();
          onClose();
          break;
        case "Enter": {
          e.preventDefault();
          e.stopPropagation();
          const item = items[selectedIndex];
          item?.action();
          // Submenu items open a child card — don't close the parent menu
          // (サブメニューアイテムは子カードを開くので親を閉じない)
          if (!item?.submenu) onClose();
          break;
        }
        case "ArrowRight":
        case "l":
          e.preventDefault();
          e.stopPropagation();
          // ArrowRight / l expand the submenu without closing the parent
          // (ArrowRight / l でサブメニューを展開するが親は閉じない)
          if (items[selectedIndex]?.submenu) {
            items[selectedIndex].action();
          }
          break;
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
          setSelectedIndex((i) => Math.min(items.length - 1, i + 1));
          break;
        default:
          // Block all other keys so nothing leaks to global handlers while menu is open
          // (メニュー表示中は他のキーもグローバルハンドラに漏れないようブロックする)
          e.stopPropagation();
      }
    }

    document.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => document.removeEventListener("keydown", handleKeyDown, { capture: true });
  // items array changes when hasPaste changes, so include hasPaste in deps
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isOpenWithOpen, isActionsOpen, isSortOpen, isFolderColorOpen, isJumpKeyOpen, folder, selectedIndex, onClose, hasPaste, onOpen, onOpenWith, onActions, onSort, onToggleFavorite, onFolderColor, onJumpKey, onRename, onCopy, onCopyPath, onOpenInTerminal, onAirDrop, onPaste, onNewFolder, onNewFile, onTrash]);

  if (!isOpen || !position) return null;

  // Clamp to viewport so the card doesn't overflow when near the right or bottom edge
  // (右端・下端近くでカードがはみ出さないようビューポートにクランプする)
  const cardH = HEADER_H + items.length * ITEM_H + SEPARATOR_H + FOOTER_H;
  let x = position.x;
  let y = position.y;
  if (x + CARD_W > window.innerWidth) x = position.x - CARD_W - 8;
  if (y + cardH > window.innerHeight) y = Math.max(8, window.innerHeight - cardH - 8);

  return (
    // Overlay — dims the rest of the window to match FuzzyFinder / FavoritesPopup behaviour
    // (他のポップアップと挙動を統一するためオーバーレイで背景を暗くする)
    <div
      className="fixed inset-0 bg-black/40"
      style={{ zIndex: 70 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Card — same visual style as FuzzyFinder / FavoritesPopup */}
      <div
        ref={cardRef}
        tabIndex={-1}
        className="fixed w-52 bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl overflow-hidden animate-finder-appear outline-none"
        style={{ left: x, top: y, zIndex: 70 }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-zinc-700">
          {/* Context menu icon */}
          <svg className="w-4 h-4 text-zinc-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M4 6h16M4 12h16M4 18h7" />
          </svg>
          <span className="flex-1 text-zinc-300 text-sm font-semibold">Actions</span>
          <span className="text-xs text-zinc-500 shrink-0">Esc</span>
        </div>

        {/* Item list */}
        <div>
          {items.map((item, i) => (
            <div key={item.label}>
              {i === separatorBeforeIndex && (
                <div className="mx-3 my-1 h-px bg-zinc-700" />
              )}
              <div
                className={`flex items-center justify-between gap-3 px-4 py-[5px] cursor-pointer text-sm ${
                  i === selectedIndex
                    ? "bg-blue-600/80 text-white"
                    : `${item.danger ? "text-red-400" : "text-zinc-300"} hover:bg-zinc-800/50`
                }`}
                onMouseEnter={() => setSelectedIndex(i)}
                onClick={() => {
                  item.action();
                  if (!item.submenu) onClose();
                }}
              >
                <span className={item.danger && i === selectedIndex ? "text-red-300" : undefined}>
                  {item.label}
                </span>
                <span className={`text-xs shrink-0 ${i === selectedIndex ? "text-blue-200" : "text-zinc-600"}`}>
                  {item.hint}
                </span>
              </div>
            </div>
          ))}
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
