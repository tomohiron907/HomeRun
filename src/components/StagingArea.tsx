import { useEffect, useState } from "react";
import type { StagingEntry } from "../types";
import type { StagingAction } from "../hooks/useFileOperations";
import { cacheKeyFor } from "../hooks/useFileIcons";

const FALLBACK_DIR = "󰉋";
const FALLBACK_FILE = "󰈙";

interface Props {
  clipboard: StagingEntry[];
  onClear: () => void;
  onRemove: (path: string) => void;
  icons?: Map<string, string>;
  lastAction?: StagingAction | null;
  pasteProgress?: Map<string, { done: number; total: number }>;
}

export default function StagingArea({ clipboard, onClear, onRemove, icons, lastAction, pasteProgress }: Props) {
  // When paste is triggered, all items get the paste-out animation
  // (ペースト時に全アイテムにペーストアウトアニメーションを適用する)
  const [isPasting, setIsPasting] = useState(false);

  // Trigger paste-out animation when lastAction is paste
  // (lastActionがpasteの時にペーストアウトアニメーションを発火する)
  useEffect(() => {
    if (lastAction?.type === "paste") {
      setIsPasting(true);
      const timer = setTimeout(() => setIsPasting(false), 400);
      return () => clearTimeout(timer);
    } else {
      setIsPasting(false);
    }
  }, [lastAction]);

  if (clipboard.length === 0) return null;

  const cutCount = clipboard.filter((s) => s.operation === "cut").length;
  const label = cutCount === clipboard.length
    ? `${clipboard.length} ${clipboard.length === 1 ? "file" : "files"} cut`
    : cutCount > 0
      ? `${clipboard.length} ${clipboard.length === 1 ? "file" : "files"} staged`
      : `${clipboard.length} ${clipboard.length === 1 ? "file" : "files"} copied`;

  return (
    // z-40: below ConfirmDialog (z-50) so delete confirmation always appears on top
    // (z-40: ConfirmDialog(z-50)より低く、削除確認ダイアログが常に前面になる)
    <div data-staging-area className={`fixed bottom-4 right-4 z-40 w-64 bg-zinc-800 border border-zinc-600 rounded-xl shadow-2xl overflow-hidden ${isPasting ? "animate-paste-out" : ""}`}>
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-zinc-700/50">
        <span className="text-xs font-semibold text-zinc-300">{label}</span>
        <button
          className="text-zinc-500 hover:text-zinc-200 transition-colors text-sm leading-none"
          onClick={onClear}
          aria-label="Clear staging area"
        >
          ✕
        </button>
      </div>

      {/* File list — scrollable when many files are staged */}
      <ul className="max-h-48 overflow-y-auto">
        {clipboard.map(({ entry, operation }) => {
          const iconUrl = icons?.get(cacheKeyFor(entry));
          const isCut = operation === "cut";
          const progress = pasteProgress?.get(entry.path);
          // indeterminate when total=0 (directory or just started); deterministic when total>0
          // (total=0はディレクトリまたは開始直後で不定; total>0は確定的な進捗)
          const isIndeterminate = progress !== undefined && progress.total === 0;
          const pct = progress && progress.total > 0
            ? Math.min(100, Math.round((progress.done / progress.total) * 100))
            : 0;
          return (
            <li
              data-staging-item
              key={entry.path}
              className={`flex flex-col px-3 py-1 text-sm hover:bg-zinc-700/40 group ${isCut ? "opacity-50" : "text-zinc-300"}`}
            >
              <div className="flex items-center gap-2">
                {iconUrl ? (
                  <img
                    src={iconUrl}
                    alt=""
                    aria-hidden
                    className="w-4 h-4 shrink-0 object-contain"
                  />
                ) : (
                  <span className="text-base leading-none shrink-0 text-zinc-500">
                    {entry.is_dir ? FALLBACK_DIR : FALLBACK_FILE}
                  </span>
                )}
                <span className={`flex-1 truncate ${isCut ? "line-through text-zinc-400" : ""}`}>
                  {entry.name}
                </span>
                {/* Cut indicator badge — distinguishes cut from copy at a glance */}
                {/* (コピーと切り取りをひと目で区別できるバッジ) */}
                {isCut && (
                  <span className="text-amber-500/80 text-xs leading-none shrink-0">✂</span>
                )}
                {/* Per-entry remove button — visible only on hover */}
                {/* (ホバー時のみ表示して一覧を見やすく保つ) */}
                <button
                  className="text-zinc-600 hover:text-zinc-300 transition-colors opacity-0 group-hover:opacity-100 text-xs leading-none"
                  onClick={() => onRemove(entry.path)}
                  aria-label={`Remove ${entry.name}`}
                >
                  ✕
                </button>
              </div>

              {/* Progress bar — only visible during paste */}
              {progress !== undefined && (
                <div className="h-0.5 w-full bg-zinc-700 rounded-full overflow-hidden mt-1">
                  {isIndeterminate ? (
                    <div className="h-full w-1/3 bg-blue-500 rounded-full animate-[indeterminate_1.2s_ease-in-out_infinite]" />
                  ) : (
                    <div
                      className="h-full bg-blue-500 rounded-full transition-all duration-150"
                      style={{ width: `${pct}%` }}
                    />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {/* Footer hint */}
      <div className="px-3 py-1.5 border-t border-zinc-700/50">
        <span className="text-xs text-zinc-600">Cmd+V to paste · Esc to clear</span>
      </div>
    </div>
  );
}
