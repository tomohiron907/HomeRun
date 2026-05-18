export interface FileEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
  modified: number; // Unix timestamp in seconds, matches Rust u64
  extension: string;
  is_favorite: boolean;
  color_label: string; // empty = default folder color
}

export type ClipboardOperation = "copy" | "cut";

export interface StagingEntry {
  entry: FileEntry;
  operation: ClipboardOperation;
}

export interface ActionItem {
  id: string;
  name: string;
  path: string;
}
