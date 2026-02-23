export interface FileEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
  modified: number; // Unix timestamp in seconds, matches Rust u64
  extension: string;
}
