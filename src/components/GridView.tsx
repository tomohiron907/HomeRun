import { forwardRef, useCallback, useEffect, useRef, useState, Fragment } from "react";
import type { FileEntry } from "../types";
import type { StagingAction } from "../hooks/useFileOperations";
import { cacheKeyFor } from "../hooks/useFileIcons";
import { useBatchFilePreview } from "../hooks/useFilePreview";
import { getFolderColor } from "../utils/folderColor";
import { startDrag } from "@crabnebula/tauri-plugin-drag";
import { invoke } from "@tauri-apps/api/core";

const FALLBACK_DIR = "󰉋";
const FALLBACK_FILE = "󰈙";

// Minimum mouse movement in pixels before a mousedown becomes a drag
// (クリックとドラッグを区別するための最小移動ピクセル数)
const DRAG_THRESHOLD = 5;


interface Props {
  entries: FileEntry[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  onNavigate: (entry: FileEntry) => void;
  isLoading: boolean;
  flexClass?: string;
  icons?: Map<string, string>;
  lastAction?: StagingAction | null;
  onAnimationDone?: () => void;
  cutPaths?: Set<string>;
  renamingPath?: string | null;
  onRenameConfirm?: (newName: string) => Promise<void>;
  onRenameCancel?: () => void;
  onItemContextMenu?: (entry: FileEntry, x: number, y: number) => void;
  newItemInsertAfterIndex?: number | null;
  newItemType?: "folder" | "file" | null;
  onNewItemConfirm?: (name: string) => Promise<void>;
  onNewItemCancel?: () => void;
  // Notify parent of column count changes so keybinding navigation stays accurate
  // (列数変化を親に通知してキーバインドのグリッドナビゲーションを正確に保つ)
  onColumnCountChange?: (count: number) => void;
  matchingPaths?: Set<string> | null;  // When non-null, non-matching items are dimmed (inline search)
}

const GridView = forwardRef<HTMLDivElement, Props>(function GridView({
  entries,
  selectedIndex,
  onSelect,
  onNavigate,
  isLoading,
  flexClass,
  icons,
  lastAction,
  onAnimationDone,
  cutPaths,
  renamingPath,
  onRenameConfirm,
  onRenameCancel,
  onItemContextMenu,
  newItemInsertAfterIndex,
  newItemType,
  onNewItemConfirm,
  onNewItemCancel,
  onColumnCountChange,
  matchingPaths,
}, ref) {
  // Fetch thumbnails for image/PDF entries so the grid shows visual previews
  // (画像・PDFエントリのサムネイルを取得してグリッドに視覚的なプレビューを表示する)
  const thumbnails = useBatchFilePreview(entries, 160);

  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const [animatingPath, setAnimatingPath] = useState<string | null>(null);
  const [animationType, setAnimationType] = useState<"copy" | "cut" | null>(null);
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(new Set());

  const selectedRef = useRef<HTMLDivElement>(null);
  const prevEntriesRef = useRef(entries);

  useEffect(() => {
    if (!cutPaths || cutPaths.size === 0) {
      setCollapsedPaths(new Set());
    } else {
      setCollapsedPaths((prev) => {
        const next = new Set<string>();
        for (const p of prev) {
          if (cutPaths.has(p)) next.add(p);
        }
        return next;
      });
    }
  }, [cutPaths]);

  useEffect(() => {
    if (!lastAction || (lastAction.type !== "copy" && lastAction.type !== "cut")) {
      setAnimatingPath(null);
      setAnimationType(null);
      return;
    }
    const targetPath = lastAction.path;
    const found = entries.some((e) => e.path === targetPath);
    if (!found) return;

    setAnimatingPath(targetPath);
    setAnimationType(lastAction.type);

    const timer = setTimeout(() => {
      setAnimatingPath(null);
      setAnimationType(null);
      if (lastAction.type === "cut") {
        setCollapsedPaths((prev) => new Set(prev).add(targetPath));
      }
      onAnimationDone?.();
    }, 400);

    return () => clearTimeout(timer);
  }, [lastAction]);

  // Scroll selected cell into view; use "center" on directory change, "nearest" for j/k
  // (ディレクトリ変更時はcenter、j/k移動時はnearestでスクロールしてジャンプを抑制する)
  useEffect(() => {
    const dirChanged = prevEntriesRef.current !== entries;
    prevEntriesRef.current = entries;
    selectedRef.current?.scrollIntoView({ block: dirChanged ? "center" : "nearest" });
  }, [selectedIndex, entries]);

  // Observe container width to compute column count for grid navigation
  // (コンテナ幅を監視して列数を計算し、グリッドナビゲーションに使用する)
  const setRefs = useCallback(
    (el: HTMLDivElement | null) => {
      (selectedRef as React.MutableRefObject<HTMLDivElement | null>);
      if (typeof ref === "function") {
        ref(el);
      } else if (ref) {
        (ref as React.MutableRefObject<HTMLDivElement | null>).current = el;
      }
    },
    [ref]
  );

  // Use a separate ref for ResizeObserver so it doesn't conflict with the forwarded ref
  // (ResizeObserver用の別refを使い、転送されたrefとの競合を避ける)
  const containerRef = useRef<HTMLDivElement>(null);
  const mergedRef = useCallback(
    (el: HTMLDivElement | null) => {
      (containerRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
      setRefs(el);
    },
    [setRefs]
  );

  useEffect(() => {
    // Read actual column count from computed style instead of estimating from width,
    // so j/k navigation steps match the CSS grid exactly even when the grid wraps unexpectedly.
    // (CSSグリッドの実際の列数をcomputedStyleから読み取る。width/cellWidthで推定すると
    //  auto-fillの実値とずれてj/kが斜め移動になるため)
    const obs = new ResizeObserver(() => {
      if (!containerRef.current) return;
      const cols = getComputedStyle(containerRef.current)
        .gridTemplateColumns.split(" ").length;
      onColumnCountChange?.(Math.max(1, cols));
    });
    if (containerRef.current) obs.observe(containerRef.current);
    return () => obs.disconnect();
  }, [onColumnCountChange]);

  const handleMouseDown = useCallback((e: React.MouseEvent, entry: FileEntry, index: number) => {
    if (e.button !== 0) return;

    const startX = e.clientX;
    const startY = e.clientY;
    let dragStarted = false;

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (dragStarted) return;
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD) {
        dragStarted = true;
        cleanup();
        setDraggingIndex(index);
        setHoveredIndex(null);
        invoke<string>("get_drag_icon_path", { path: entry.path })
          .then((iconPath) => startDrag({ item: [entry.path], icon: iconPath }))
          .catch((err) => console.error("Drag failed:", err))
          .finally(() => setDraggingIndex(null));
      }
    };

    const onMouseUp = () => cleanup();
    const cleanup = () => {
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
    };
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  }, []);

  if (isLoading) {
    return (
      <div className={`${flexClass ?? "flex-1"} flex items-center justify-center text-zinc-500 text-sm`}>
        Loading…
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <div className={`${flexClass ?? "flex-1"} flex items-center justify-center text-zinc-500 text-sm`}>
        Empty directory
      </div>
    );
  }

  return (
    <div
      ref={mergedRef}
      tabIndex={-1}
      className={`${flexClass ?? "flex-1"} overflow-y-auto p-2 outline-none
        grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-2 content-start`}
    >
      {entries.map((entry, index) => {
        const isSelected = index === selectedIndex && !newItemType;
        const isCut = cutPaths?.has(entry.path) ?? false;
        const isCutHidden = isCut && collapsedPaths.has(entry.path);
        // Dim non-matching items during inline search so matches stand out relatively
        // (インライン検索中、非マッチアイテムをdimして相対的にマッチを目立たせる)
        const isDimmed = matchingPaths != null && !matchingPaths.has(entry.path) && !isSelected;

        let animClass = "";
        if (animatingPath === entry.path) {
          if (animationType === "copy") animClass = "animate-copy-flash";
          else if (animationType === "cut") animClass = "animate-cut-slide";
        }

        // Prefer thumbnail for image/PDF; fall back to OS icon then Nerd Font glyph
        // (画像・PDFはサムネイル優先、なければOSアイコン、さらになければNerd Fontグリフにフォールバック)
        const thumbnailUrl = thumbnails.get(entry.path);
        const iconUrl = icons?.get(cacheKeyFor(entry));
        const colorDef = entry.is_dir && entry.color_label ? getFolderColor(entry.color_label) : null;

        return (
          <Fragment key={entry.path}>
            <div
              ref={isSelected ? selectedRef : null}
              onMouseDown={(e) => handleMouseDown(e, entry, index)}
              onMouseEnter={() => setHoveredIndex(index)}
              onMouseLeave={() => setHoveredIndex(null)}
              onClick={() => entry.is_dir ? onNavigate(entry) : onSelect(index)}
              onDoubleClick={() => { if (!entry.is_dir) onNavigate(entry); }}
              onContextMenu={(e) => {
                e.preventDefault();
                onSelect(index);
                onItemContextMenu?.(entry, e.clientX, e.clientY);
              }}
              className={`flex flex-col items-center gap-1 p-2 rounded-lg cursor-pointer
                ${draggingIndex === index ? "opacity-40" : ""}
                ${isSelected ? "bg-blue-600/80 text-white" : hoveredIndex === index && draggingIndex === null ? "bg-zinc-700/30" : ""}
                ${isCut ? "opacity-30" : ""}
                ${isDimmed ? "opacity-30 pointer-events-none" : ""}
                ${animClass}`}
              style={isCutHidden ? { display: "none" } : undefined}
            >
              {thumbnailUrl ? (
                entry.extension.toLowerCase() === "svg" ? (
                  <div className="w-24 h-24 bg-white rounded shrink-0 flex items-center justify-center">
                    <img src={thumbnailUrl} alt="" aria-hidden className="w-full h-full object-contain rounded" />
                  </div>
                ) : (
                  <img src={thumbnailUrl} alt="" aria-hidden className="w-24 h-24 object-contain shrink-0 rounded" />
                )
              ) : iconUrl ? (
                <img
                  src={iconUrl}
                  alt=""
                  aria-hidden
                  className="w-24 h-24 object-contain shrink-0"
                  style={colorDef?.imgFilter ? { filter: colorDef.imgFilter } : undefined}
                />
              ) : (
                <span className={`text-6xl leading-none shrink-0 w-24 h-24 flex items-center justify-center ${colorDef ? colorDef.twClass : ""}`}>
                  {entry.is_dir ? FALLBACK_DIR : FALLBACK_FILE}
                </span>
              )}
              {renamingPath === entry.path ? (
                <GridRenameInput
                  initialName={entry.name}
                  isDir={entry.is_dir}
                  onConfirm={(n) => onRenameConfirm?.(n) ?? Promise.resolve()}
                  onCancel={() => onRenameCancel?.()}
                />
              ) : (
                <span className="text-xs text-center line-clamp-2 break-all w-full text-zinc-300">
                  {entry.is_favorite && (
                    <span className="text-amber-400 mr-0.5">★</span>
                  )}
                  {entry.name}
                </span>
              )}
            </div>

            {/* Phantom cell for new folder/file — appears directly after the cursor cell
                (新規アイテムの仮セルをカーソルセルの直後に挿入する) */}
            {newItemType && newItemInsertAfterIndex === index && (
              <div className="flex flex-col items-center gap-1 p-2 rounded-lg bg-blue-600/80 ring-2 ring-blue-400">
                <span className="text-5xl leading-none shrink-0 w-16 h-16 flex items-center justify-center">
                  {newItemType === "folder" ? FALLBACK_DIR : FALLBACK_FILE}
                </span>
                <GridRenameInput
                  initialName={newItemType === "folder" ? "untitled folder" : "untitled file"}
                  isDir={newItemType === "folder"}
                  onConfirm={onNewItemConfirm ?? (() => Promise.resolve())}
                  onCancel={onNewItemCancel ?? (() => {})}
                />
              </div>
            )}
          </Fragment>
        );
      })}
    </div>
  );
});

function GridRenameInput({ initialName, isDir, onConfirm, onCancel }: {
  initialName: string;
  isDir: boolean;
  onConfirm: (name: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Track IME composition state manually because on macOS/WebKit, compositionend
  // fires BEFORE keydown, so e.nativeEvent.isComposing is already false by the time we check it.
  // (macOSではcompositionendがkeydownより先に発火するため、rAFで遅延させて確定Enterを無視する)
  const isComposingRef = useRef(false);

  // Select basename only on mount, leaving the extension unselected — mirrors Finder behaviour
  // (マウント時にベース名のみ選択し拡張子を非選択にする — Finderと同じ挙動)
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const dotIndex = !isDir ? initialName.lastIndexOf(".") : -1;
    const end = dotIndex > 0 ? dotIndex : initialName.length;
    el.focus();
    el.setSelectionRange(0, end);
  }, []);

  const commit = async () => {
    const trimmed = value.trim();
    if (!trimmed) return;
    try {
      await onConfirm(trimmed);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      inputRef.current?.focus();
    }
  };

  return (
    <span className="w-full flex flex-col items-center min-w-0">
      <input
        ref={inputRef}
        className={`bg-transparent outline-none border-b text-xs text-center w-full min-w-0 caret-white
          ${error ? "border-red-400" : "border-blue-400"}`}
        value={value}
        onChange={(e) => { setValue(e.target.value); setError(null); }}
        onCompositionStart={() => { isComposingRef.current = true; }}
        onCompositionEnd={() => { requestAnimationFrame(() => { isComposingRef.current = false; }); }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (isComposingRef.current) return;
          if (e.key === "Enter") { e.preventDefault(); commit(); }
          else if (e.key === "Escape") { e.preventDefault(); onCancel(); }
        }}
        onBlur={() => { if (!error) onCancel(); }}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      />
      {error && (
        <span className="text-red-400 text-xs mt-0.5 whitespace-nowrap">{error}</span>
      )}
    </span>
  );
}

export default GridView;
