import { forwardRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { FileEntry } from "../types";
import type { StagingAction } from "../hooks/useFileOperations";
import { cacheKeyFor } from "../hooks/useFileIcons";
import { useBatchFilePreview } from "../hooks/useFilePreview";
import { getFolderColor } from "../utils/folderColor";
import { BARE_CURSOR_BG, MARKED_BG } from "../utils/selectionStyle";
import { useGlide } from "../hooks/useGlide";
import { beginFileDrag } from "../utils/fileDrag";

const FALLBACK_DIR = "󰉋";
const FALLBACK_FILE = "󰈙";

// Initial row height guess for the virtualizer: 96px thumbnail + 2-line label + p-2 + gap-2.
// Rows that deviate are corrected by measureElement.
// (仮想スクロールの初期見積り行高。実際の高さはmeasureElementで補正される)
const ESTIMATED_GRID_ROW_HEIGHT = 150;

// p-2 on the scroll container (スクロールコンテナのp-2ぶん)
const GRID_PADDING = 8;


// A single grid cell: either a real entry or the phantom new folder/file input
// (グリッドの1セル。実エントリか新規作成用のファントムセルのいずれか)
type GridCell =
  | { kind: "entry"; entry: FileEntry; index: number }
  | { kind: "phantom" };

interface Props {
  dirPath: string;  // Directory the entries belong to; the cursor glides within it and cuts between two
  entries: FileEntry[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  onNavigate: (entry: FileEntry) => void;
  markedPaths?: ReadonlySet<string>;  // Entries picked together with Cmd/Shift, besides the cursor
  onToggleMark?: (index: number) => void;
  onExtendMarks?: (index: number) => void;
  onMoveCursor?: (index: number) => void;  // Moves the cursor without dropping the marks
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
  dirPath,
  entries,
  selectedIndex,
  onSelect,
  onNavigate,
  markedPaths,
  onToggleMark,
  onExtendMarks,
  onMoveCursor,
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
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const [animatingPaths, setAnimatingPaths] = useState<ReadonlySet<string>>(new Set());
  const [animationType, setAnimationType] = useState<"copy" | "cut" | null>(null);
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(new Set());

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
      setAnimatingPaths(new Set());
      setAnimationType(null);
      return;
    }
    const actedOn = new Set(lastAction.paths);
    const targets = entries.filter((e) => actedOn.has(e.path)).map((e) => e.path);
    if (targets.length === 0) return;

    setAnimatingPaths(new Set(targets));
    setAnimationType(lastAction.type);

    const timer = setTimeout(() => {
      setAnimatingPaths(new Set());
      setAnimationType(null);
      if (lastAction.type === "cut") {
        setCollapsedPaths((prev) => new Set([...prev, ...targets]));
      }
      onAnimationDone?.();
    }, 400);

    return () => clearTimeout(timer);
  }, [lastAction]);

  // Forward the scroll container to the parent (focus management) while keeping a local ref
  // (スクロールコンテナを親のフォーカス制御に転送しつつローカルでも保持する)
  const setRefs = useCallback(
    (el: HTMLDivElement | null) => {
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

  // Column count is measured off a hidden probe div rather than the scroll container:
  // virtualization means the container itself is no longer a grid, and estimating from
  // width diverges from auto-fill's real track count (which makes j/k move diagonally).
  // (仮想化でコンテナ自体がgridでなくなるため、同じgridクラスを持つ不可視プローブから実列数を読む。
  //  幅からの推定はauto-fillの実値とずれてj/kが斜め移動になる)
  const probeRef = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(1);

  useEffect(() => {
    const obs = new ResizeObserver(() => {
      if (!probeRef.current) return;
      const next = Math.max(
        1,
        getComputedStyle(probeRef.current).gridTemplateColumns.split(" ").length
      );
      setCols(next);
      onColumnCountChange?.(next);
    });
    if (probeRef.current) obs.observe(probeRef.current);
    return () => obs.disconnect();
  }, [onColumnCountChange]);

  // Flatten entries and the phantom new-item cell into a single ordered list before chunking
  // into rows — the phantom is a real grid cell, so slicing rows without it would misalign
  // every following cell by one.
  // (ファントムセルも実セルとして並ぶため、行分割の前に一列の配列へ平坦化してから cols 個ずつ切る)
  const { cells, posOfEntry } = useMemo(() => {
    const cells: GridCell[] = [];
    const posOfEntry = new Map<number, number>();
    entries.forEach((entry, index) => {
      // Cut entries whose animation finished are dropped from the list entirely so the
      // remaining cells close ranks, matching the old display:none reflow
      // (カット完了セルはリストから外し、後続セルを詰める。従来のdisplay:noneと同じ見た目)
      if (cutPaths?.has(entry.path) && collapsedPaths.has(entry.path)) return;
      posOfEntry.set(index, cells.length);
      cells.push({ kind: "entry", entry, index });
      if (newItemType && newItemInsertAfterIndex === index) {
        cells.push({ kind: "phantom" });
      }
    });
    return { cells, posOfEntry };
  }, [entries, newItemType, newItemInsertAfterIndex, cutPaths, collapsedPaths]);

  // Only rows in view are mounted, so render cost no longer scales with entry count
  // (可視行のみDOM化することでエントリ数に依存しない描画コストにする)
  const rowVirtualizer = useVirtualizer({
    count: Math.ceil(cells.length / cols),
    getScrollElement: () => containerRef.current,
    estimateSize: () => ESTIMATED_GRID_ROW_HEIGHT,
    overscan: 4,
  });

  const barRef = useRef<HTMLDivElement>(null);
  const { moveBar, reveal } = useGlide(containerRef);
  const placedRef = useRef<{ dirPath: string; pos: number; cols: number; key: string } | null>(null);

  // Runs after every render because cells also move when the window is resized or rows above
  // are measured (ウィンドウ幅の変更や上の行の実測でもセルは動くため、毎レンダー確認する)
  useLayoutEffect(() => {
    const el = containerRef.current;
    const bar = barRef.current;
    const pos = posOfEntry.get(selectedIndex);
    if (!el || !bar || pos == null) {
      placedRef.current = null;
      return;
    }
    const prev = placedRef.current;
    const sameGrid = prev?.dirPath === dirPath && prev.cols === cols;
    const row = rowVirtualizer.measurementsCache[Math.floor(pos / cols)];
    const cell = el.querySelector<HTMLElement>(`[data-entry-index="${selectedIndex}"]`);

    let glide = sameGrid;
    if (!sameGrid || prev.pos !== pos) {
      // Rows far away are only estimated until they mount, so leave those jumps to the
      // virtualizer, which corrects itself as it measures
      // (遠くの行の高さは推定値のため、実測しながら補正できる仮想スクロール側に任せる)
      if (sameGrid && cell && row) glide = reveal(row.start, row.end + GRID_PADDING * 2, true);
      else {
        glide = false;
        rowVirtualizer.scrollToIndex(Math.floor(pos / cols), { align: sameGrid ? "auto" : "center" });
      }
    }
    // Not mounted yet: the scroll above brings the cell in with a later render
    // (まだDOMに無い場合は、上のスクロールで現れた後のレンダーで配置する)
    bar.style.visibility = cell && row ? "" : "hidden";
    if (!cell || !row) {
      placedRef.current = { dirPath, pos, cols, key: "" };
      return;
    }
    const box = { x: cell.offsetLeft, y: row.start + cell.offsetTop, w: cell.offsetWidth, h: cell.offsetHeight };
    const key = Object.values(box).join();
    if (!sameGrid || prev.key !== key) moveBar(bar, box, glide && prev?.key !== "");
    placedRef.current = { dirPath, pos, cols, key };
  });

  const virtualRows = rowVirtualizer.getVirtualItems();

  // Only the mounted rows (plus the virtualizer's overscan) get thumbnails. Requesting the
  // whole directory would fire ~1000 concurrent NSImage decodes on a folder like ~/Downloads,
  // which is what made grid mode unusable there.
  // (マウント済み行＋オーバースキャンぶんだけサムネイルを要求する。全件要求すると
  //  ~/Downloadsのようなフォルダで約1000件のデコードが同時発火し、グリッドが実用外になる)
  const firstRow = virtualRows[0]?.index ?? 0;
  const lastRow = virtualRows[virtualRows.length - 1]?.index ?? -1;
  const visibleEntries = useMemo(() => {
    const out: FileEntry[] = [];
    const end = Math.min((lastRow + 1) * cols, cells.length);
    for (let i = firstRow * cols; i < end; i++) {
      const cell = cells[i];
      if (cell?.kind === "entry") out.push(cell.entry);
    }
    return out;
  }, [cells, cols, firstRow, lastRow]);

  const thumbnails = useBatchFilePreview(visibleEntries, 160);

  const handleMouseDown = useCallback((e: React.MouseEvent, entry: FileEntry, index: number) => {
    // Grabbing one of the marked entries carries all of them; grabbing any other carries just
    // that one, as Finder does (選択中の項目をつかめば全部、それ以外なら単体を運ぶ。Finderと同じ)
    const paths = markedPaths?.has(entry.path)
      ? entries.filter((it) => markedPaths.has(it.path)).map((it) => it.path)
      : [entry.path];
    beginFileDrag(e, paths, {
      onStart: () => {
        setDraggingIndex(index);
        setHoveredIndex(null);
      },
      onEnd: () => setDraggingIndex(null),
    });
  }, [entries, markedPaths]);

  // Checked before navigation so that a modified click can pick folders without entering them
  // (修飾キー付きクリックでは、フォルダに入らずに選択できるようにする)
  const handleClick = (e: React.MouseEvent, entry: FileEntry, index: number) => {
    if (e.metaKey && onToggleMark) onToggleMark(index);
    else if (e.shiftKey && onExtendMarks) onExtendMarks(index);
    else if (entry.is_dir) onNavigate(entry);
    else onSelect(index);
  };

  const hasMarks = (markedPaths?.size ?? 0) > 0;
  const isDraggingMarks = draggingIndex !== null && (markedPaths?.has(entries[draggingIndex]?.path) ?? false);

  const animClassFor = (path: string) => {
    if (!animatingPaths.has(path)) return "";
    if (animationType === "copy") return "animate-copy-flash";
    return animationType === "cut" ? "animate-cut-slide" : "";
  };

  const cursorEntry = entries[selectedIndex];
  const barClass = !cursorEntry || newItemType
    ? "hidden"
    : [
        // The cursor can rest on an entry just removed from the marks; solid blue there would
        // make it look like it is still picked (選択から外した項目が、まだ選ばれているように見えるのを防ぐ)
        hasMarks && !markedPaths?.has(cursorEntry.path) ? BARE_CURSOR_BG : "bg-blue-600/80",
        draggingIndex === selectedIndex || isDraggingMarks ? "opacity-40" : "",
        animationType === "cut" ? animClassFor(cursorEntry.path) : "",
        cutPaths?.has(cursorEntry.path) ? "opacity-30" : "",
      ].join(" ");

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
      className={`${flexClass ?? "flex-1"} overflow-y-auto p-2 outline-none`}
    >
      {/* Zero-height probe carrying the real grid classes; only exists so the column count
          can still be read from computed style after the container stopped being a grid
          (コンテナがgridでなくなった後も実列数をcomputedStyleから読むための高さ0のプローブ) */}
      <div
        ref={probeRef}
        aria-hidden
        className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-2 h-0 invisible"
      />
      {/* Spacer holds the full scroll height while only the visible rows are mounted
          (全行ぶんのスクロール高さをこのdivが確保し、実DOMは可視範囲のみマウントする) */}
      <div className="relative w-full" style={{ height: rowVirtualizer.getTotalSize() }}>
      <div ref={barRef} data-cursor-bar className="absolute top-0 left-0 pointer-events-none">
        <div className={`w-full h-full rounded-lg ${barClass}`} />
      </div>
      {virtualRows.map((virtualRow) => (
        <div
          key={virtualRow.key}
          data-index={virtualRow.index}
          ref={rowVirtualizer.measureElement}
          className="absolute top-0 left-0 w-full grid gap-2 pb-2"
          // pb-2 reproduces the row gap that the container's gap-2 used to provide,
          // and is included in the measured height so rows stay evenly spaced
          // (行間のgap-2の代わり。計測高さに含まれるので行間隔が保たれる)
          style={{
            transform: `translateY(${virtualRow.start}px)`,
            gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))`,
          }}
        >
      {cells.slice(virtualRow.index * cols, virtualRow.index * cols + cols).map((cell) => {
        if (cell.kind === "phantom") {
          return (
            /* Phantom cell for new folder/file — sits directly after the cursor cell
               (新規アイテムの仮セルをカーソルセルの直後に挿入する) */
            <div key="__phantom__" className="flex flex-col items-center gap-1 p-2 rounded-lg bg-blue-600/80 ring-2 ring-blue-400">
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
          );
        }
        const { entry, index } = cell;
        const isSelected = index === selectedIndex && !newItemType;
        const isMarked = markedPaths?.has(entry.path) ?? false;
        const isCut = cutPaths?.has(entry.path) ?? false;
        // Dim non-matching items during inline search so matches stand out relatively
        // (インライン検索中、非マッチアイテムをdimして相対的にマッチを目立たせる)
        const isDimmed = matchingPaths != null && !matchingPaths.has(entry.path) && !isSelected;

        const animClass = animClassFor(entry.path);

        // Prefer thumbnail for image/PDF; fall back to OS icon then Nerd Font glyph
        // (画像・PDFはサムネイル優先、なければOSアイコン、さらになければNerd Fontグリフにフォールバック)
        const thumbnailUrl = thumbnails.get(entry.path);
        const iconUrl = icons?.get(cacheKeyFor(entry));
        const colorDef = entry.is_dir && entry.color_label ? getFolderColor(entry.color_label) : null;

        return (
            <div
              key={entry.path}
              data-entry-index={index}
              onMouseDown={(e) => handleMouseDown(e, entry, index)}
              onMouseEnter={() => setHoveredIndex(index)}
              onMouseLeave={() => setHoveredIndex(null)}
              onClick={(e) => handleClick(e, entry, index)}
              onDoubleClick={(e) => { if (!entry.is_dir && !e.metaKey && !e.shiftKey) onNavigate(entry); }}
              onContextMenu={(e) => {
                e.preventDefault();
                // Finder keeps the selection when one of its items is right-clicked, so the menu can act on
                // all of them (Finderと同じく、選択中の項目の右クリックでは選択を保ち、全部を操作できるようにする)
                if (isMarked) onMoveCursor?.(index);
                else onSelect(index);
                onItemContextMenu?.(entry, e.clientX, e.clientY);
              }}
              className={`flex flex-col items-center gap-1 p-2 rounded-lg cursor-pointer
                ${draggingIndex === index || (isMarked && isDraggingMarks) ? "opacity-40" : ""}
                ${isSelected ? "" : isMarked ? MARKED_BG : hoveredIndex === index && draggingIndex === null ? "bg-zinc-700/30" : ""}
                ${isCut ? "opacity-30" : ""}
                ${isDimmed ? "opacity-30 pointer-events-none" : ""}
                ${animClass}`}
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
        );
      })}
        </div>
      ))}
      </div>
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
