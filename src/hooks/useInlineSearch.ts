import { useState, useEffect, useCallback } from "react";
import type { FileEntry } from "../types/index";

export interface UseInlineSearchReturn {
  isOpen: boolean;
  query: string;
  matchingIndices: number[];
  currentMatchPosition: number;
  open: () => void;
  close: () => void;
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
    setIsOpen(true);
    setQueryState("");
    setMatchingIndices([]);
  }, []);

  const close = useCallback(() => {
    setIsOpen(false);
    setQueryState("");
    setMatchingIndices([]);
    // selectedIndex intentionally not reset — cursor stays at last match position
    // (Esc後もカーソルを最後のマッチ位置に残すためselectedIndexはリセットしない)
  }, []);

  const setQuery = useCallback((q: string) => {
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

  const currentMatchPosition = matchingIndices.indexOf(selectedIndex);

  return {
    isOpen,
    query,
    matchingIndices,
    currentMatchPosition,
    open,
    close,
    setQuery,
    navigateNext,
    navigatePrev,
  };
}
