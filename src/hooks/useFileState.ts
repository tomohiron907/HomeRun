import { useState, useCallback, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { FileEntry } from "../types";

export function useFileState() {
  const [currentPath, setCurrentPath] = useState<string>("");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);

  const loadDir = useCallback(async (path: string) => {
    setIsLoading(true);
    try {
      const result = await invoke<FileEntry[]>("list_dir", { path });
      setEntries(result);
      setSelectedIndex(0);
    } catch (err) {
      console.error("Failed to list directory:", err);
      setEntries([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Start in the user's home directory instead of "/" for a friendlier default
  useEffect(() => {
    invoke<string>("get_home_dir")
      .then((home) => {
        setCurrentPath(home);
        return loadDir(home);
      })
      .catch(() => {
        setCurrentPath("/");
        void loadDir("/");
      });
  }, [loadDir]);

  const navigate = useCallback(
    (path: string) => {
      setCurrentPath(path);
      void loadDir(path);
    },
    [loadDir]
  );

  const goUp = useCallback(() => {
    // Split on "/" and drop the last segment; guard against going above root
    const parts = currentPath.split("/").filter(Boolean);
    const parent = parts.length > 0 ? "/" + parts.slice(0, -1).join("/") : "/";
    navigate(parent || "/");
  }, [currentPath, navigate]);

  const openSelected = useCallback(async (path: string) => {
    try {
      await invoke("open_file", { path });
    } catch (err) {
      console.error("Failed to open file:", err);
    }
  }, []);

  const search = useCallback(
    async (query: string) => {
      if (!query.trim()) {
        // Empty query restores the plain directory listing
        void loadDir(currentPath);
        return;
      }
      setIsLoading(true);
      try {
        const result = await invoke<FileEntry[]>("search_files", {
          root: currentPath,
          query,
        });
        setEntries(result);
        setSelectedIndex(0);
      } catch (err) {
        console.error("Search failed:", err);
      } finally {
        setIsLoading(false);
      }
    },
    [currentPath, loadDir]
  );

  return {
    currentPath,
    entries,
    selectedIndex,
    setSelectedIndex,
    navigate,
    goUp,
    openSelected,
    search,
    isLoading,
  };
}
