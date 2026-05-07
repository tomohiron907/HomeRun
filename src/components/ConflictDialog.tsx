import { useEffect } from "react";

interface Props {
  conflictNames: string[];
  onOverwrite: () => void;
  onAddNumber: () => void;
  onCancel: () => void;
}

export default function ConflictDialog({ conflictNames, onOverwrite, onAddNumber, onCancel }: Props) {
  // Handle keyboard shortcuts without removing global keybindings — stopPropagation keeps
  // the dialog keys isolated from the main navigation handler
  // (グローバルキーバインドを解除せずダイアログ専用にEnter/Escapeを処理するためstopPropagationを使う)
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        onAddNumber();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    }
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [onAddNumber, onCancel]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="bg-zinc-900 border border-zinc-700/60 rounded-2xl shadow-2xl w-72 overflow-hidden">
        {/* Content */}
        <div className="px-5 pt-5 pb-4 flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <p className="text-zinc-100 text-sm font-semibold tracking-tight">Name Conflict</p>
            <p className="text-zinc-500 text-xs leading-relaxed">
              {conflictNames.length === 1
                ? "An item with this name already exists."
                : `${conflictNames.length} items already exist in the destination.`}
            </p>
          </div>
          <ul className="max-h-28 overflow-y-auto flex flex-col gap-px">
            {conflictNames.map((name) => (
              <li key={name} className="text-zinc-400 text-xs truncate py-0.5 px-1.5 rounded bg-zinc-800/60">
                {name}
              </li>
            ))}
          </ul>
        </div>

        {/* Button row */}
        <div className="border-t border-zinc-800 flex">
          <button
            className="flex-1 py-3 text-xs text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/50 transition-colors"
            onClick={onCancel}
          >
            Cancel
          </button>
          <div className="w-px bg-zinc-800" />
          <button
            className="flex-1 py-3 text-xs text-zinc-200 hover:text-white hover:bg-zinc-800/50 transition-colors font-medium"
            onClick={onAddNumber}
          >
            Add Number
          </button>
          <div className="w-px bg-zinc-800" />
          <button
            className="flex-1 py-3 text-xs text-red-400/80 hover:text-red-400 hover:bg-zinc-800/50 transition-colors"
            onClick={onOverwrite}
          >
            Overwrite
          </button>
        </div>
      </div>
    </div>
  );
}
