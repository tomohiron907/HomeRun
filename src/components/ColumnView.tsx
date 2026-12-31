import { forwardRef, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { FileEntry } from "../types";
import type { StagingAction } from "../hooks/useFileOperations";
import { cacheKeyFor } from "../hooks/useFileIcons";
import { getFolderColor } from "../utils/folderColor";
import { BARE_CURSOR_BG, MARKED_BG } from "../utils/selectionStyle";
import { useGlide } from "../hooks/useGlide";
import { beginFileDrag } from "../utils/fileDrag";

const FALLBACK_DIR = "󰉋";
const FALLBACK_FILE = "󰈙";

// Initial row height guess for the virtualizer: text-sm (20px) + py-1 (4+4).
// Rows that deviate (rename errors, collapsed cut rows) are corrected by measureElement.
// (仮想スクロールの初期見積り行高。リネームエラー等の可変行はmeasureElementで実測補正される)
const ESTIMATED_ROW_HEIGHT = 28;

interface Props {
  dirPath: string;  // Directory the entries belong to; the cursor glides within it and cuts between two
  scrollMemory?: Map<string, number>;  // Last scroll position per directory, shared by both columns
  entries: FileEntry[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  onNavigate: (entry: FileEntry) => void;
  markedPaths?: ReadonlySet<string>;  // Entries picked together with Cmd/Shift, besides the cursor
  onToggleMark?: (index: number) => void;
  onExtendMarks?: (index: number) => void;
  onMoveCursor?: (index: number) => void;  // Moves the cursor without dropping the marks
  isLoading: boolean;
  flexClass?: string;  // Overrides the flex sizing of the root div; defaults to "flex-1"
  isActive?: boolean;  // When false, highlights use zinc instead of blue to show the column is not focused
  icons?: Map<string, string>;  // OS icon cache from useFileIcons(); falls back to Nerd Font glyphs while loading
  lastAction?: StagingAction | null;  // Most recent staging action for triggering animations
  onAnimationDone?: () => void;       // Called when the staging animation finishes
  cutPaths?: Set<string>;  // Paths that have been cut — visually hidden from the column
  renamingPath?: string | null;       // Path of the entry currently being renamed
  onRenameConfirm?: (newName: string) => Promise<void>;
  onRenameCancel?: () => void;
  onItemContextMenu?: (entry: FileEntry, x: number, y: number) => void;
  newItemInsertAfterIndex?: number | null;  // Insert phantom row after this index (selectedIndex)
  newItemType?: "folder" | "file" | null;
  onNewItemConfirm?: (name: string) => Promise<void>;
  onNewItemCancel?: () => void;
  matchingPaths?: Set<string> | null;  // When non-null, non-matching rows are dimmed (inline search)
  sortMatchesFirst?: boolean;          // When true, matching rows float to the top of the list
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}K`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}M`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)}G`;
}

const ColumnView = forwardRef<HTMLDivElement, Props>(function ColumnView({
  dirPath,
  scrollMemory,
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
  isActive,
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
  matchingPaths,
  sortMatchesFirst,
}, ref) {
  // The scroll container is both forwarded to the parent (focus management) and needed
  // locally by the virtualizer, so a callback ref feeds both.
  // (スクロールコンテナは親のフォーカス制御と仮想スクロールの両方で必要なのでcallback refで共有する)
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const mergedRef = useCallback((el: HTMLDivElement | null) => {
    scrollRef.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) (ref as React.MutableRefObject<HTMLDivElement | null>).current = el;
  }, [ref]);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  // Track which entry paths are currently animating and their animation type
  // (アニメーション中のエントリパスとタイプを追跡し、CSSクラスを切り替える)
  const [animatingPaths, setAnimatingPaths] = useState<ReadonlySet<string>>(new Set());
  const [animationType, setAnimationType] = useState<"copy" | "cut" | null>(null);
  // Paths whose cut animation has finished and should now be collapsed
  // (カットアニメーション完了後に折りたたむパスの集合)
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(new Set());

  // Reset collapsed paths when cutPaths changes (e.g. clipboard cleared or paste completed)
  // (クリップボードクリアやペースト完了時にcutPathsが変わったら折りたたみをリセットする)
  useEffect(() => {
    if (!cutPaths || cutPaths.size === 0) {
      setCollapsedPaths(new Set());
    } else {
      // Keep only paths still in cutPaths
      setCollapsedPaths((prev) => {
        const next = new Set<string>();
        for (const p of prev) {
          if (cutPaths.has(p)) next.add(p);
        }
        return next;
      });
    }
  }, [cutPaths]);

  // Trigger animation when lastAction changes for copy/cut
  // (copy/cut時にlastActionの変化を検知してアニメーションを開始する)
  useEffect(() => {
    if (!lastAction || (lastAction.type !== "copy" && lastAction.type !== "cut")) {
      setAnimatingPaths(new Set());
      setAnimationType(null);
      return;
    }
    // Only animate entries in the active column
    // (アクティブカラムのエントリのみアニメーションする)
    if (isActive === false) return;

    const actedOn = new Set(lastAction.paths);
    const targets = entries.filter((e) => actedOn.has(e.path)).map((e) => e.path);
    if (targets.length === 0) return;

    setAnimatingPaths(new Set(targets));
    setAnimationType(lastAction.type);

    const timer = setTimeout(() => {
      setAnimatingPaths(new Set());
      setAnimationType(null);
      // Collapse the row after the cut animation finishes so it visually disappears
      // (カットアニメーション後に行を折りたたんで視覚的に消す)
      if (lastAction.type === "cut") {
        setCollapsedPaths((prev) => new Set([...prev, ...targets]));
      }
      onAnimationDone?.();
    }, 400);

    return () => clearTimeout(timer);
  }, [lastAction]);

  // When sortMatchesFirst is on, float matching entries to the top; otherwise keep original order.
  // (sortMatchesFirstが有効なとき、マッチエントリを先頭に浮かせる)
  const displayIndices = useMemo(() => {
    if (!sortMatchesFirst || !matchingPaths || matchingPaths.size === 0) {
      return entries.map((_, i) => i);
    }
    const matching: number[] = [];
    const nonMatching: number[] = [];
    entries.forEach((e, i) => {
      if (matchingPaths.has(e.path)) matching.push(i);
      else nonMatching.push(i);
    });
    return [...matching, ...nonMatching];
  }, [entries, matchingPaths, sortMatchesFirst]);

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

  // Reverse lookup of displayIndices so the cursor's entry index maps back to a virtual row
  // (displayIndicesの逆引き。カーソルのエントリindexから仮想行の位置を求める)
  const virtualPosOf = useMemo(() => {
    const m = new Map<number, number>();
    displayIndices.forEach((origIdx, pos) => m.set(origIdx, pos));
    return m;
  }, [displayIndices]);

  // Only rows in view are mounted, so listing cost no longer scales with entry count.
  // Keying by path (not index) keeps measurements from leaking across directory changes.
  // (可視行のみDOM化することでエントリ数に依存しない描画コストにする。
  //  計測キャッシュがディレクトリ間で混ざらないようキーはindexではなくpathを使う)
  const rowVirtualizer = useVirtualizer({
    count: displayIndices.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ESTIMATED_ROW_HEIGHT,
    getItemKey: (pos) => entries[displayIndices[pos]]?.path ?? pos,
    overscan: 12,
  });

  const barRef = useRef<HTMLDivElement>(null);
  const { moveBar, reveal } = useGlide(scrollRef);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const placedRef = useRef<{
    bar: HTMLElement;
    dirPath: string;
    selectedIndex: number;
    virtualPosOf: Map<number, number>;
    start: number;
    size: number;
  } | null>(null);

  // Runs after every render because a row's position can also shift when rows above it are
  // measured. Before paint, so the list never shows a frame at the wrong scroll position.
  // (上の行の実測で位置がずれることもあるため毎レンダー確認する。誤った位置が一瞬見えないよう描画前に行う)
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const bar = barRef.current;
    const pos = virtualPosOf.get(selectedIndex);
    const row = pos === undefined ? undefined : rowVirtualizer.measurementsCache[pos];
    if (!el || !bar || !row) {
      placedRef.current = null;
      return;
    }
    const prev = placedRef.current;
    const sameList = prev?.bar === bar && prev.dirPath === dirPath;
    const moved = !sameList || prev.selectedIndex !== selectedIndex || prev.virtualPosOf !== virtualPosOf;
    if (!moved && prev.start === row.start && prev.size === row.size) return;
    placedRef.current = { bar, dirPath, selectedIndex, virtualPosOf, start: row.start, size: row.size };

    let glide = sameList;
    if (!sameList) {
      // A list that moves over from the other column keeps its scroll position, so the rows
      // slide sideways without also jumping up or down
      // (隣の列から移ってきた一覧はスクロール位置を引き継ぎ、横移動中に上下へ飛ばないようにする)
      el.scrollTop = scrollMemory?.get(dirPath) ?? row.start - (el.clientHeight - row.size) / 2;
      reveal(row.start, row.start + row.size, false);
      scrollMemory?.set(dirPath, el.scrollTop);
    } else if (moved) {
      glide = reveal(row.start, row.start + row.size, true);
    }
    moveBar(bar, { x: 0, y: row.start, w: null, h: row.size }, glide);
    if (!glide && rowVirtualizer.scrollOffset !== el.scrollTop) {
      // The scroll event only arrives after paint, which would show one frame without rows
      // (scrollイベントは描画後に届き、行のない1フレームが見えてしまうため先に反映する)
      rowVirtualizer.scrollOffset = el.scrollTop;
      rerender();
    }
  });

  const hasMarks = (markedPaths?.size ?? 0) > 0;
  const isDraggingMarks = draggingIndex !== null && (markedPaths?.has(entries[draggingIndex]?.path) ?? false);

  // Determine animation class based on the current staging action
  // (ステージング操作に応じたアニメーションクラスを決定する)
  const animClassFor = (path: string) => {
    if (!animatingPaths.has(path)) return "";
    if (animationType === "copy") return "animate-copy-flash";
    return animationType === "cut" ? "animate-cut-slide" : "";
  };

  const cursorEntry = entries[selectedIndex];
  const barClass = !cursorEntry || newItemType
    ? "hidden"
    : [
        hasMarks && !markedPaths?.has(cursorEntry.path)
          ? BARE_CURSOR_BG
          // Inactive columns use zinc highlight so the active column's blue stands out clearly
          : isActive !== false ? "bg-blue-600/80" : "bg-zinc-700/60",
        draggingIndex === selectedIndex || isDraggingMarks ? "opacity-40" : "",
        // A cut row slides away, and its highlight has to leave with it
        // (カットした行は横に滑って消えるため、ハイライトも一緒に動かす)
        animationType === "cut" ? animClassFor(cursorEntry.path) : "",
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
    // tabIndex allows this div to receive DOM focus so keyboard state is clear
    // outline-none suppresses the browser's default focus ring
    // (tabIndexでDOMフォーカスを受け取れるようにし、outline-noneでデフォルトのフォーカスリングを非表示にする)
    <div
      ref={mergedRef}
      tabIndex={-1}
      onScroll={(e) => scrollMemory?.set(dirPath, e.currentTarget.scrollTop)}
      className={`${flexClass ?? "flex-1"} overflow-y-auto border-r border-zinc-700/50 outline-none`}
    >
      {/* Spacer holds the full scroll height while only the visible window is mounted
          (全行ぶんのスクロール高さをこのdivが確保し、実DOMは可視範囲のみマウントする) */}
      <div className="relative w-full" style={{ height: rowVirtualizer.getTotalSize() }}>
      {/* One bar shared by all rows, since a background owned by each row can only blink from
          row to row (行ごとの背景では瞬間的に切り替わるしかないため、全行で1本のバーを共有する) */}
      <div ref={barRef} data-cursor-bar className="absolute top-0 left-0 w-full pointer-events-none">
        <div className={`w-full h-full ${barClass}`} />
      </div>
      {rowVirtualizer.getVirtualItems().map((virtualRow) => {
        const origIdx = displayIndices[virtualRow.index];
        const entry = entries[origIdx];
        // Suppress the highlight on the real entry when a phantom row is active below it —
        // the phantom row itself takes the cursor role visually
        // (ファントム行が直下に表示中は実エントリのハイライトを消し、ファントム行がカーソルを担う)
        const isSelected = origIdx === selectedIndex && !newItemType;
        const isMarked = markedPaths?.has(entry.path) ?? false;
        // The cursor can rest on an entry just removed from the marks; solid blue there would
        // make it look like it is still picked (選択から外した項目が、まだ選ばれているように見えるのを防ぐ)
        const isBareCursor = isSelected && hasMarks && !isMarked;

        // Dim non-matching rows during inline search so matches stand out relatively
        // (インライン検索中、非マッチ行をdimして相対的にマッチ行を目立たせる)
        const isDimmed = matchingPaths != null && !matchingPaths.has(entry.path) && !isSelected;

        const animClass = animClassFor(entry.path);

        // Hide entries that have been cut and whose animation has completed
        // (カット済みかつアニメーション完了のエントリを折りたたんで非表示にする)
        const isCutHidden = cutPaths?.has(entry.path) && collapsedPaths.has(entry.path);


        return (
          // measureElement reads data-index, so the phantom row below is measured together
          // with its parent row and the total height stays correct
          // (measureElementはdata-indexを見るため、ファントム行も含めた実高さが反映される)
          <div
            key={virtualRow.key}
            data-index={virtualRow.index}
            ref={rowVirtualizer.measureElement}
            className="absolute top-0 left-0 w-full"
            style={{ transform: `translateY(${virtualRow.start}px)` }}
          >
            <div
              data-entry-index={origIdx}
              onMouseDown={(e) => handleMouseDown(e, entry, origIdx)}
              className={`flex items-center px-3 gap-2 text-sm cursor-pointer ${draggingIndex === origIdx || (isMarked && isDraggingMarks) ? "opacity-40" : ""} ${isSelected
                ? (isActive !== false && !isBareCursor ? "text-white" : "text-zinc-300")
                : isMarked
                ? MARKED_BG
                : `text-zinc-300 ${hoveredIndex === origIdx && draggingIndex === null ? "bg-zinc-700/30" : ""}`
                } ${animClass} ${isCutHidden ? "" : "py-1"} ${isDimmed ? "opacity-30 pointer-events-none" : ""}`}
              style={isCutHidden ? { height: 0, opacity: 0, padding: 0, overflow: "hidden", transition: "height 0.3s, opacity 0.3s, padding 0.3s" } : undefined}
              onMouseEnter={() => setHoveredIndex(origIdx)}
              onMouseLeave={() => setHoveredIndex(null)}
              onClick={(e) => handleClick(e, entry, origIdx)}
              onDoubleClick={(e) => { if (!entry.is_dir && !e.metaKey && !e.shiftKey) onNavigate(entry); }}
              onContextMenu={(e) => {
                e.preventDefault();
                // Select the right-clicked item so context actions target the correct entry
                // (右クリックしたアイテムを選択状態にしてコンテキスト操作が正しいエントリを対象にする)
                // Finder keeps the selection when one of its items is right-clicked, so the menu can act on
                // all of them (Finderと同じく、選択中の項目の右クリックでは選択を保ち、全部を操作できるようにする)
                if (isMarked) onMoveCursor?.(origIdx);
                else onSelect(origIdx);
                onItemContextMenu?.(entry, e.clientX, e.clientY);
              }}
            >
              {(() => {
                const url = icons?.get(cacheKeyFor(entry));
                const colorDef = entry.is_dir && entry.color_label ? getFolderColor(entry.color_label) : null;
                return url ? (
                  <img
                    src={url}
                    alt=""
                    aria-hidden
                    className="w-4 h-4 shrink-0 object-contain"
                    style={colorDef?.imgFilter ? { filter: colorDef.imgFilter } : undefined}
                  />
                ) : (
                  <span className={`text-base leading-none shrink-0 ${colorDef ? colorDef.twClass : ""}`}>
                    {entry.is_dir ? FALLBACK_DIR : FALLBACK_FILE}
                  </span>
                );
              })()}
              {renamingPath === entry.path ? (
                <RenameInput
                  initialName={entry.name}
                  isDir={entry.is_dir}
                  onConfirm={(n) => onRenameConfirm?.(n) ?? Promise.resolve()}
                  onCancel={() => onRenameCancel?.()}
                />
              ) : (
                <span className="flex-1 truncate">{entry.name}</span>
              )}
              {entry.is_dir ? (
                <>
                  {entry.is_favorite && (
                    <span className={`shrink-0 text-xs ${isSelected ? "text-amber-300" : "text-amber-400"}`}>★</span>
                  )}
                  <span className={isSelected ? (isActive !== false ? "text-blue-200" : "text-zinc-400") : "text-zinc-600"}>›</span>
                </>
              ) : (
                <span className={`text-xs shrink-0 ${isSelected ? (isActive !== false ? "text-blue-200" : "text-zinc-400") : "text-zinc-500"}`}>
                  {formatSize(entry.size)}
                </span>
              )}
            </div>

            {/* Phantom row for new folder/file — inserted directly below the cursor row.
                Styled as selected (blue) because the cursor conceptually lives here during input.
                (入力中はカーソルがここにあるので選択行と同じ青いスタイルを適用する) */}
            {newItemType && newItemInsertAfterIndex === origIdx && (
              <div className={`flex items-center px-3 gap-2 py-1 text-sm ${isActive !== false ? "bg-blue-600/80 text-white" : "bg-zinc-700/60 text-zinc-300"}`}>
                <span className="text-base leading-none shrink-0">
                  {newItemType === "folder" ? FALLBACK_DIR : FALLBACK_FILE}
                </span>
                <RenameInput
                  initialName={newItemType === "folder" ? "untitled folder" : "untitled file"}
                  isDir={newItemType === "folder"}
                  onConfirm={onNewItemConfirm ?? (() => Promise.resolve())}
                  onCancel={onNewItemCancel ?? (() => {})}
                />
              </div>
            )}
          </div>
        );
      })}
      </div>
    </div>
  );
});

function RenameInput({ initialName, isDir, onConfirm, onCancel }: {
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
      // Keep the input open and show the error so the user can choose a different name
      // (エラー時は入力を閉じず別の名前を入力できるよう表示したままにする)
      setError(e instanceof Error ? e.message : String(e));
      inputRef.current?.focus();
    }
  };

  return (
    <span className="flex-1 flex flex-col min-w-0">
      <input
        ref={inputRef}
        className={`bg-transparent outline-none border-b text-sm min-w-0 caret-white ${error ? "border-red-400" : "border-blue-400"}`}
        value={value}
        onChange={(e) => { setValue(e.target.value); setError(null); }}
        onCompositionStart={() => { isComposingRef.current = true; }}
        onCompositionEnd={() => { requestAnimationFrame(() => { isComposingRef.current = false; }); }}
        onKeyDown={(e) => {
          // Prevent global navigation from intercepting editing keys
          // (編集中のキーがグローバルナビゲーションに横取りされないよう伝播を止める)
          e.stopPropagation();
          if (isComposingRef.current) return;
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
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

export default ColumnView;
