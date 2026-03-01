import { useState, useCallback } from "react";

export interface HistoryEntry {
  path: string;
  name: string;
}

export function useHistoryPopup() {
  const [isOpen, setIsOpen] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Deduplicate and prepend; skip if the same path is already at the head.
  // Capped at 50 so memory stays bounded without requiring cleanup logic elsewhere.
  // (先頭が同一パスの場合はスキップ、重複排除＋50件上限でメモリを抑える)
  const push = useCallback((path: string) => {
    setHistory((prev) => {
      if (prev[0]?.path === path) return prev;
      const name = path.split("/").pop() || path;
      const filtered = prev.filter((e) => e.path !== path);
      return [{ path, name }, ...filtered].slice(0, 50);
    });
  }, []);

  const open = useCallback(() => {
    setIsOpen(true);
    setSelectedIndex(0);
  }, []);

  const close = useCallback(() => setIsOpen(false), []);

  const moveUp = useCallback(() => setSelectedIndex((i) => Math.max(0, i - 1)), []);

  const moveDown = useCallback(
    (count: number) => setSelectedIndex((i) => Math.min(count - 1, i + 1)),
    []
  );

  return { isOpen, history, selectedIndex, push, open, close, moveUp, moveDown };
}
