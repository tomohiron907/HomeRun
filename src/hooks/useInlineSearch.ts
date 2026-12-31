import { useState, useEffect, useCallback, useMemo } from "react";
import type { FileEntry } from "../types/index";
import { switchToAsciiInput } from "../utils/inputSource";

export interface UseInlineSearchReturn {
  isOpen: boolean;
  isConfirmed: boolean;
  query: string;
  matchingIndices: number[];
  displayIndices: number[];
  currentMatchPosition: number;
  open: () => void;
  close: () => void;
  confirm: () => void;
  setQuery: (q: string) => void;
  navigateNext: () => void;
  navigatePrev: () => void;
}

export function useInlineSearch(
  entries: FileEntry[],
  selectedIndex: number,
  setSelectedIndex: (i: number) => void,
): UseInlineSearchReturn {
  const [isOpen, setIsOpen] = useState(false);
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [query, setQueryState] = useState("");
  const [matchingIndices, setMatchingIndices] = useState<number[]>([]);

  // Recompute matches whenever query or entries change
  // (クエリまたはエントリの変化に応じてマッチを再計算する)
  const computeMatches = useCallback((q: string, es: FileEntry[]) => {
    if (!q) return [];
    const lower = q.toLowerCase();
    return es.reduce<number[]>((acc, entry, i) => {
      if (entry.name.toLowerCase().includes(lower)) acc.push(i);
      return acc;
    }, []);
  }, []);

  const open = useCallback(() => {
    // Not awaited so the search UI appears without waiting for the IPC round-trip
    // (IPCの往復を待たずに検索UIを表示するためawaitしない)
    void switchToAsciiInput();
    setIsOpen(true);
    setIsConfirmed(false);
    setQueryState("");
    setMatchingIndices([]);
  }, []);

  const close = useCallback(() => {
    setIsOpen(false);
    setIsConfirmed(false);
    setQueryState("");
    setMatchingIndices([]);
    // selectedIndex intentionally not reset — cursor stays at last match position
    // (Esc後もカーソルを最後のマッチ位置に残すためselectedIndexはリセットしない)
  }, []);

  const confirm = useCallback(() => {
    setIsConfirmed(true);
  }, []);

  const setQuery = useCallback((q: string) => {
    setIsConfirmed(false);
    setQueryState(q);
    const matches = computeMatches(q, entries);
    setMatchingIndices(matches);
    // Jump to first match immediately so the user sees a result as they type
    // (入力と同時に最初のマッチへジャンプして結果をすぐ見えるようにする)
    if (matches.length > 0) setSelectedIndex(matches[0]);
  }, [entries, setSelectedIndex, computeMatches]);

  const navigateNext = useCallback(() => {
    if (matchingIndices.length === 0) return;
    const pos = matchingIndices.indexOf(selectedIndex);
    const next = pos === -1 || pos === matchingIndices.length - 1
      ? matchingIndices[0]
      : matchingIndices[pos + 1];
    setSelectedIndex(next);
  }, [matchingIndices, selectedIndex, setSelectedIndex]);

  const navigatePrev = useCallback(() => {
    if (matchingIndices.length === 0) return;
    const pos = matchingIndices.indexOf(selectedIndex);
    const prev = pos <= 0
      ? matchingIndices[matchingIndices.length - 1]
      : matchingIndices[pos - 1];
    setSelectedIndex(prev);
  }, [matchingIndices, selectedIndex, setSelectedIndex]);

  // Auto-close on directory navigation to prevent stale match highlights
  // (ディレクトリ移動後に古いハイライトが残らないよう自動でクローズする)
  useEffect(() => {
    if (isOpen) {
      close();
    }
    // Only trigger when entries identity changes (i.e. directory changed)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries]);

  // Sorted display order: matching entries first, then non-matching, mirroring ColumnView's sortMatchesFirst layout.
  // Used by useKeybindings so j/k follows the visual order rather than the original array order.
  // (ColumnViewのsortMatchesFirst表示順に合わせてj/kが視覚順で動けるようにする)
  const displayIndices = useMemo(() => {
    if (!query || matchingIndices.length === 0) return entries.map((_, i) => i);
    const matchingSet = new Set(matchingIndices);
    const nonMatching = entries.reduce<number[]>((acc, _, i) => {
      if (!matchingSet.has(i)) acc.push(i);
      return acc;
    }, []);
    return [...matchingIndices, ...nonMatching];
  }, [query, matchingIndices, entries]);

  const currentMatchPosition = matchingIndices.indexOf(selectedIndex);

  return {
    isOpen,
    isConfirmed,
    query,
    matchingIndices,
    displayIndices,
    currentMatchPosition,
    open,
    close,
    confirm,
    setQuery,
    navigateNext,
    navigatePrev,
  };
}
