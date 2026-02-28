import { useState } from "react";

interface Position {
  x: number;
  y: number;
}

interface UseContextMenuReturn {
  isOpen: boolean;
  position: Position | null;
  open: (pos: Position) => void;
  close: () => void;
}

export function useContextMenu(): UseContextMenuReturn {
  const [isOpen, setIsOpen] = useState(false);
  const [position, setPosition] = useState<Position | null>(null);

  const open = (pos: Position) => {
    setPosition(pos);
    setIsOpen(true);
  };

  const close = () => {
    setIsOpen(false);
    setPosition(null);
  };

  return { isOpen, position, open, close };
}
