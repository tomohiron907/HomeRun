// "~/" in config expands with a trailing slash while paths built by goUp have none, so both
// must map to the same directory (設定の"~/"由来のパスは末尾スラッシュ付きになるため正規化する)
export function normalizePath(path: string): string {
  return path.replace(/\/+$/, "") || "/";
}

export function parentOf(path: string): string | null {
  const p = normalizePath(path);
  if (p === "/") return null;
  return p.slice(0, p.lastIndexOf("/")) || "/";
}
