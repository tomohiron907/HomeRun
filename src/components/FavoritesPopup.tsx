import { useEffect, useRef } from "react";
import type { FavoriteItem } from "../hooks/useFavoritesPopup";
import { getFolderColor } from "../utils/folderColor";

interface FavoritesPopupProps {
  isOpen: boolean;
  favorites: FavoriteItem[];
  selectedIndex: number;
  onSelect: (item: FavoriteItem) => void;
  onClose: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onEject: (path: string) => void;
}

export default function FavoritesPopup({
  isOpen,
  favorites,
  selectedIndex,
  onSelect,
  onClose,
  onMoveUp,
  onMoveDown,
  onEject,
}: FavoritesPopupProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLDivElement>(null);

  // requestAnimationFrame avoids a browser bug where focus called synchronously
  // during render has no effect because the element isn't composited yet
  // (描画前にフォーカスを呼ぶとブラウザバグで効かないためrAFで遅延させる)
  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => cardRef.current?.focus());
    }
  }, [isOpen]);

  // Keep the selected row visible as the user moves through the list
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  // Capture navigation / confirm / close keys before they reach global handlers
  // (特殊キーのみstopPropagationしてグローバルハンドラへの伝播を防ぐ)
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
          const selected = favorites[selectedIndex];
          if (selected) onSelect(selected);
          break;
        }
        case "ArrowUp":
        case "k":
          e.preventDefault();
          e.stopPropagation();
          onMoveUp();
          break;
        case "ArrowDown":
        case "j":
          e.preventDefault();
          e.stopPropagation();
          onMoveDown();
          break;
      }
    }

    document.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => document.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [isOpen, favorites, selectedIndex, onClose, onSelect, onMoveUp, onMoveDown]);

  if (!isOpen) return null;

  return (
    // Overlay — clicking the backdrop closes the popup
    <div
      className="fixed inset-0 bg-black/40 flex items-start justify-center pt-20"
      style={{ zIndex: 60 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Card — receives focus so keydown capture works immediately on open */}
      <div
        ref={cardRef}
        tabIndex={-1}
        className="w-[560px] bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl overflow-hidden animate-finder-appear outline-none"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center gap-2 px-4 py-3 border-b border-zinc-700">
          {/* Bookmark icon */}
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
              d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"
            />
          </svg>
          <span className="flex-1 text-zinc-300 text-sm font-semibold">Favorites</span>
          <span className="text-xs text-zinc-500 shrink-0">Esc to close</span>
        </div>

        {/* Favorites list */}
        <div className="overflow-y-auto max-h-80">
          {favorites.length === 0 ? (
            <div className="px-4 py-6 text-center text-zinc-400 text-sm">
              Loading…
            </div>
          ) : (
            favorites.map((item, i) => {
              // Insert a "Volumes" section header before the first volume entry
              // (ボリュームセクションの先頭にセパレータを挿入する)
              const showVolumeSeparator =
                item.is_volume && (i === 0 || !favorites[i - 1].is_volume);
              // Insert a "Cloud" section header before the first cloud entry
              // (クラウドセクションの先頭にセパレータを挿入する)
              const showCloudSeparator =
                item.is_cloud && (i === 0 || !favorites[i - 1].is_cloud);
              return (
                <div key={item.path}>
                  {showVolumeSeparator && (
                    <div className="flex items-center gap-2 px-4 pt-2 pb-1">
                      <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
                        Volumes
                      </span>
                      <div className="flex-1 h-px bg-zinc-700" />
                    </div>
                  )}
                  {showCloudSeparator && (
                    <div className="flex items-center gap-2 px-4 pt-2 pb-1">
                      <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
                        Cloud
                      </span>
                      <div className="flex-1 h-px bg-zinc-700" />
                    </div>
                  )}
                  <div
                    ref={i === selectedIndex ? selectedRef : undefined}
                    className={`flex items-center gap-3 px-4 py-2 cursor-pointer ${
                      i === selectedIndex
                        ? "bg-blue-600/80 text-white"
                        : "text-zinc-300 hover:bg-zinc-800/50"
                    }`}
                    onMouseEnter={() => {
                      // Update selection on hover so Enter confirms what the pointer is over
                      // (ポインターが乗っている行をEnterで確定できるようhover時に選択更新)
                      const diff = i - selectedIndex;
                      if (diff > 0) for (let d = 0; d < diff; d++) onMoveDown();
                      else if (diff < 0) for (let d = 0; d < -diff; d++) onMoveUp();
                    }}
                    onMouseDown={() => onSelect(item)}
                  >
                    {item.is_cloud ? (
                      /* Cloud icon — sky-400 to distinguish from volumes (amber) and folders (blue)
                         (クラウドはamberボリューム・blueフォルダと区別するためsky-400を使用) */
                      <svg className="w-4 h-4 shrink-0 text-sky-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                          d="M3 15a4 4 0 004 4h9a5 5 0 10-.1-9.999 5.002 5.002 0 10-9.78 2.096A4.001 4.001 0 003 15z" />
                      </svg>
                    ) : item.is_volume ? (
                      /* External drive icon for removable volumes (リムーバブルディスクはドライブアイコンで表示) */
                      <svg
                        className="w-4 h-4 shrink-0 text-amber-400"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <rect x="2" y="6" width="20" height="14" rx="2" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2 10h20" />
                        <circle cx="17" cy="15" r="1.5" fill="currentColor" stroke="none" />
                      </svg>
                    ) : (
                      /* Folder icon for regular favorites (通常のお気に入りはフォルダアイコン) */
                      <svg
                        className={`w-4 h-4 shrink-0 ${getFolderColor(item.color_label)?.twClass ?? "text-blue-400"}`}
                        fill="currentColor"
                        viewBox="0 0 20 20"
                      >
                        <path d="M2 6a2 2 0 012-2h5l2 2h5a2 2 0 012 2v6a2 2 0 01-2 2H4a2 2 0 01-2-2V6z" />
                      </svg>
                    )}
                    <span className="font-bold text-sm truncate">{item.name}</span>
                    <span
                      className={`text-xs truncate flex-1 ${
                        i === selectedIndex ? "text-blue-200" : "text-zinc-500"
                      }`}
                    >
                      {item.path}
                    </span>
                    {item.is_volume && (
                      /* Eject button — stopPropagation prevents the row's onMouseDown from firing
                         (行のonMouseDownが発火しないようstopPropagationで伝播を止める) */
                      <button
                        className={`shrink-0 p-0.5 rounded hover:bg-white/10 ${
                          i === selectedIndex ? "text-blue-200 hover:text-white" : "text-zinc-500 hover:text-zinc-300"
                        }`}
                        title="Eject"
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          onEject(item.path);
                        }}
                      >
                        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M5 16h14v2H5v-2zm7-11L4.5 14h15L12 5z" />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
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
