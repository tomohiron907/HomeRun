// Follows macOS's "Reduce motion" setting, read on each use because it can change while running
// (macOSの「視差効果を減らす」に従う。起動中に変わりうるため毎回読む)
export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
