import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FileEntry } from "../types";

const NONE: ReadonlySet<string> = new Set();

/// Marks several entries on top of the single cursor. Clicks follow Finder's rules, where a
/// plain one drops the marks. Keyboard moves keep them, otherwise entries that aren't next to
/// each other could not be picked without the mouse.
/// Paths are stored rather than indices so a reload or re-sort keeps the same files marked.
/// (クリックはFinderと同じ規則。キーボードの移動では、離れた項目もマウスなしで選べるよう選択を保つ。
///  再読み込みや並べ替えで別のファイルに移らないよう、indexではなくパスで持つ)
export function useMultiSelect(
  entries: FileEntry[],
  selectedIndex: number,
  setCursor: (index: number) => void,
  // Indices a range may cover, in the order they are shown
  // (範囲選択の対象になるindexを、画面の表示順に並べたもの)
  selectableOrder: number[],
) {
  const [stored, setStored] = useState<ReadonlySet<string>>(NONE);
  const anchorRef = useRef<string | null>(null);
  // Marks that existed when the anchor was set; a range is redrawn on top of these so that
  // shrinking it gives back only what the range itself added
  // (範囲を縮めたとき、範囲が足した分だけを外すための土台)
  const baseRef = useRef<ReadonlySet<string>>(NONE);
  // The cursor always sits somewhere, first on row 0. Only a position the user chose may join
  // the marks, or the first Cmd+click in a folder would silently add its first file
  // (カーソルは常にどこかにあるため、本人が選んだ位置だけを含める。そうしないと、フォルダを開いて
  //  最初のCmd+クリックで先頭のファイルが知らないうちに混ざる)
  const chosenRef = useRef<string | null>(null);

  const markedPaths = useMemo(() => {
    if (stored.size === 0) return stored;
    return new Set(entries.filter((e) => stored.has(e.path)).map((e) => e.path));
  }, [stored, entries]);

  // Without this, marks would come back when returning to the folder
  // (フォルダに戻ったときに以前の選択が復活しないようにする)
  useEffect(() => {
    if (stored.size > 0 && markedPaths.size === 0) setStored(NONE);
  }, [stored, markedPaths]);

  const clearMarks = useCallback(() => {
    setStored(NONE);
    anchorRef.current = null;
    // Otherwise the next Cmd+click would bring back the entry the cursor was left on
    // (次のCmd+クリックで、カーソルが残っている項目まで選択に戻るのを防ぐ)
    chosenRef.current = null;
    baseRef.current = NONE;
  }, []);

  const selectOnly = useCallback((index: number) => {
    clearMarks();
    chosenRef.current = entries[index]?.path ?? null;
    setCursor(index);
  }, [clearMarks, entries, setCursor]);

  const moveCursor = useCallback((index: number) => {
    // The next Shift range starts here and adds to what is already marked
    // (次のShift範囲はここから始め、選択済みのものに足す)
    anchorRef.current = null;
    chosenRef.current = entries[index]?.path ?? null;
    setCursor(index);
  }, [entries, setCursor]);

  const toggleAt = useCallback((index: number) => {
    const path = entries[index]?.path;
    if (!path) return;
    const next = new Set(markedPaths);
    const cursorPath = entries[selectedIndex]?.path;
    if (next.size === 0 && cursorPath && cursorPath !== path && cursorPath === chosenRef.current) {
      next.add(cursorPath);
    }
    if (next.delete(path)) {
      chosenRef.current = null;
    } else {
      next.add(path);
      chosenRef.current = path;
    }
    setStored(next);
    anchorRef.current = path;
    baseRef.current = next;
    setCursor(index);
  }, [entries, selectedIndex, markedPaths, setCursor]);

  const extendTo = useCallback((index: number) => {
    const target = entries[index];
    if (!target) return;
    let anchorIndex = markedPaths.size > 0
      ? entries.findIndex((e) => e.path === anchorRef.current)
      : -1;
    if (anchorIndex === -1) {
      anchorIndex = selectedIndex;
      anchorRef.current = entries[selectedIndex]?.path ?? null;
      baseRef.current = markedPaths;
    }
    const from = selectableOrder.indexOf(anchorIndex);
    const to = selectableOrder.indexOf(index);
    const range = from === -1 || to === -1
      ? [anchorIndex, index]
      : selectableOrder.slice(Math.min(from, to), Math.max(from, to) + 1);
    const next = new Set(baseRef.current);
    for (const i of range) if (entries[i]) next.add(entries[i].path);
    setStored(next);
    chosenRef.current = target.path;
    setCursor(index);
  }, [entries, selectedIndex, markedPaths, selectableOrder, setCursor]);

  return { markedPaths, clearMarks, selectOnly, moveCursor, toggleAt, extendTo };
}
