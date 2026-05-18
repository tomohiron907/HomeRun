import { useState, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";

export interface FavoriteItem {
  name: string;
  path: string;
  is_volume: boolean;
  is_cloud: boolean;
  color_label: string;
}

export function useFavoritesPopup() {
  const [isOpen, setIsOpen] = useState(false);
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const open = useCallback(async () => {
    setIsOpen(true);
    setSelectedIndex(0);
    try {
      const items = await invoke<FavoriteItem[]>("get_favorites");
      setFavorites(items);
    } catch (err) {
      console.error("get_favorites failed:", err);
    }
  }, []);

  const close = useCallback(() => setIsOpen(false), []);

  const moveUp = useCallback(() => setSelectedIndex((i) => Math.max(0, i - 1)), []);

  const moveDown = useCallback(
    (count: number) => setSelectedIndex((i) => Math.min(count - 1, i + 1)),
    []
  );

  const eject = useCallback(async (path: string) => {
    try {
      await invoke("eject_volume", { path });
      // Refresh the list so the ejected volume disappears immediately
      // (排出後すぐリストから消えるよう即時リロードする)
      const items = await invoke<FavoriteItem[]>("get_favorites");
      setFavorites(items);
      setSelectedIndex((i) => Math.min(i, Math.max(0, items.length - 1)));
    } catch (err) {
      console.error("eject_volume failed:", err);
    }
  }, []);

  return { isOpen, favorites, selectedIndex, open, close, moveUp, moveDown, eject };
}
