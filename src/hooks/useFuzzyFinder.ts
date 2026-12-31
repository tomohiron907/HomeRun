import { useState, useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { switchToAsciiInput } from "../utils/inputSource";

export interface FuzzyResult {
  name: string;
  path: string;
  is_dir: boolean;
  parent_path: string;
  score: number;
  color_label: string;
}

export function useFuzzyFinder(currentPath: string) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQueryState] = useState("");
  const [results, setResults] = useState<FuzzyResult[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isIndexing, setIsIndexing] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const open = useCallback(async () => {
    // Not awaited so the search UI appears without waiting for the IPC round-trip
    // (IPCの往復を待たずに検索UIを表示するためawaitしない)
    void switchToAsciiInput();
    setIsOpen(true);
    setQueryState("");
    setResults([]);
    setSelectedIndex(0);
    setIsIndexing(true);
    try {
      await invoke("build_search_index");
    } catch (err) {
      console.error("Failed to build search index:", err);
    } finally {
      setIsIndexing(false);
    }
  }, []);

  const close = useCallback(() => {
    setIsOpen(false);
    setQueryState("");
    setResults([]);
    setSelectedIndex(0);
    if (debounceRef.current !== null) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }, []);

  const setQuery = useCallback((q: string) => {
    setQueryState(q);
    setSelectedIndex(0);

    // 80ms debounce balances responsiveness with reducing IPC round-trips
    // (80msのデバウンスでレスポンスとIPCコスト削減のバランスを取る)
    if (debounceRef.current !== null) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      try {
        const hits = await invoke<FuzzyResult[]>("fuzzy_search", {
          query: q,
          currentDir: currentPath,
        });
        setResults(hits);
      } catch (err) {
        console.error("fuzzy_search failed:", err);
      }
    }, 80);
  }, [currentPath]);

  const moveUp = useCallback(() => {
    setSelectedIndex((i) => Math.max(0, i - 1));
  }, []);

  const moveDown = useCallback((count: number) => {
    setSelectedIndex((i) => Math.min(count - 1, i + 1));
  }, []);

  const getSelected = useCallback(
    (resultList: FuzzyResult[]) => resultList[selectedIndex] ?? null,
    [selectedIndex]
  );

  return {
    isOpen,
    query,
    results,
    selectedIndex,
    isIndexing,
    open,
    close,
    setQuery,
    moveUp,
    moveDown,
    getSelected,
  };
}
