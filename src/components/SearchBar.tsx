import { forwardRef } from "react";

interface Props {
  onSearch: (query: string) => void;
  onFocusChange: (focused: boolean) => void;
  currentPath: string;
}

const SearchBar = forwardRef<HTMLInputElement, Props>(
  ({ onSearch, onFocusChange, currentPath }, ref) => {
    return (
      <div className="flex items-center gap-3 px-4 py-2.5 border-b border-zinc-700/50 bg-zinc-800/60 shrink-0">
        <span className="text-zinc-400 text-sm">⌕</span>
        <input
          ref={ref}
          type="text"
          placeholder={`Search in ${currentPath || "…"}`}
          className="flex-1 bg-transparent text-zinc-100 placeholder-zinc-500 text-sm outline-none"
          onChange={(e) => onSearch(e.target.value)}
          onFocus={() => onFocusChange(true)}
          onBlur={() => onFocusChange(false)}
          onKeyDown={(e) => {
            // Escape returns focus to file list without triggering further keybindings
            if (e.key === "Escape") {
              e.currentTarget.blur();
            }
          }}
        />
        <span className="text-zinc-600 text-xs truncate max-w-64">{currentPath}</span>
      </div>
    );
  }
);

SearchBar.displayName = "SearchBar";

export default SearchBar;
