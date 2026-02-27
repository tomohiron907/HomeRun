import { useEffect } from "react";
import type { FileEntry } from "../types";

interface ConfirmDialogProps {
  entry: FileEntry;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({
  entry,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  // Handle Enter/Escape without removing global keybindings — stopPropagation keeps
  // the dialog keys isolated from the main navigation handler
  // (グローバルキーバインドを解除せずダイアログ専用にEnter/Escapeを処理するためstopPropagationを使う)
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        onConfirm();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    }
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [onConfirm, onCancel]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-zinc-800 border border-zinc-600 rounded-xl shadow-2xl p-6 w-80 flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-zinc-100 text-sm font-semibold">Move to Trash?</p>
          <p className="text-zinc-400 text-xs break-all">{entry.name}</p>
        </div>
        <div className="flex gap-2 justify-end">
          <button
            className="px-3 py-1.5 rounded-lg text-sm text-zinc-300 bg-zinc-700 hover:bg-zinc-600 transition-colors"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            className="px-3 py-1.5 rounded-lg text-sm text-white bg-red-600 hover:bg-red-500 transition-colors"
            onClick={onConfirm}
          >
            Move to Trash
          </button>
        </div>
      </div>
    </div>
  );
}
