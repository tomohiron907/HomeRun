import { useCallback, useEffect, useRef } from "react";
import { prefersReducedMotion } from "../utils/motion";

// Time constant of the approach: the distance left shrinks to about a third every GLIDE_TAU ms,
// so a single step reads as settled after roughly 0.1 s
// (残り距離がこの時間ごとに約1/3になる。1回の移動は約0.1秒で落ち着いて見える)
const GLIDE_TAU = 28;

// Presses closer together than this are a held key (これより短い間隔の移動はキーの長押しとみなす)
const REPEAT_INTERVAL = 60;

interface Box {
  x: number;
  y: number;
  w: number | null;  // null leaves the width to CSS
  h: number;
}

interface Glide {
  bar: HTMLElement;
  current: Box;
  target: Box;
  scrollTarget: number | null;
  lastScroll: number;
  lastMove: number;
  tau: number;
  frame: number;
  time: number;
}

function paint(g: Glide) {
  // WebKit rounds scrollTop to whole pixels, so the bar is rounded the same way while scrolling;
  // otherwise it shivers against the edge of the list it is pinned to
  // (WebKitはscrollTopを整数に丸めるため、スクロール中はバーも丸めて端での細かな揺れを防ぐ)
  const y = g.scrollTarget === null ? g.current.y : Math.round(g.current.y);
  g.bar.style.transform = `translate(${g.current.x}px, ${y}px)`;
  if (g.current.w !== null) g.bar.style.width = `${g.current.w}px`;
  g.bar.style.height = `${g.current.h}px`;
}

/**
 * Moves the cursor bar and the list's scroll position together in one loop.
 *
 * It chases the target instead of playing a fixed-length animation, so a key pressed mid-way
 * redirects the motion without restarting it or making the input wait.
 * (固定長のアニメーションを再生せず目標を追いかける方式にして、途中でキーが押されても
 *  動きが途切れたり入力を待たせたりしないようにする)
 */
export function useGlide(scrollRef: React.RefObject<HTMLElement | null>) {
  const glideRef = useRef<Glide | null>(null);

  const step = useCallback((now: number) => {
    const g = glideRef.current;
    if (!g) return;
    // Frames stop while the window is hidden, so cap the gap
    // (ウィンドウ非表示中はフレームが止まるため、経過時間に上限を設ける)
    const dt = Math.min(Math.max(now - g.time, 4), 64);
    g.time = now;
    const k = 1 - Math.exp(-dt / g.tau);

    g.current.x += (g.target.x - g.current.x) * k;
    g.current.y += (g.target.y - g.current.y) * k;

    const el = scrollRef.current;
    let scroll = g.lastScroll;
    if (el && g.scrollTarget !== null) {
      // Someone else moved the list (wheel, scrollbar): let them have it
      // (ホイールなど他の操作で動いたら、スクロールの主導権を譲る)
      if (Math.abs(el.scrollTop - Math.round(g.lastScroll)) > 2) {
        g.scrollTarget = null;
      } else {
        scroll += (g.scrollTarget - scroll) * k;
      }
    }

    const settled =
      Math.abs(g.target.x - g.current.x) < 0.4 &&
      Math.abs(g.target.y - g.current.y) < 0.4 &&
      (g.scrollTarget === null || Math.abs(g.scrollTarget - scroll) < 0.4);
    if (settled) {
      g.current = { ...g.target };
      if (g.scrollTarget !== null) scroll = g.scrollTarget;
    }
    if (el && g.scrollTarget !== null) {
      el.scrollTop = Math.round(scroll);
      g.lastScroll = scroll;
    }
    paint(g);
    if (settled) {
      g.scrollTarget = null;
      g.frame = 0;
    } else {
      g.frame = requestAnimationFrame(step);
    }
  }, [scrollRef]);

  useEffect(() => () => {
    if (glideRef.current) cancelAnimationFrame(glideRef.current.frame);
    glideRef.current = null;
  }, []);

  const run = useCallback((g: Glide) => {
    if (g.frame) return;
    g.time = performance.now();
    g.frame = requestAnimationFrame(step);
  }, [step]);

  /** Places the bar. Without `animate`, or when the bar was just mounted, it lands at once. */
  const moveBar = useCallback((bar: HTMLElement, target: Box, animate: boolean) => {
    const g = glideRef.current;
    if (!g || g.bar !== bar || !animate || prefersReducedMotion()) {
      if (g) cancelAnimationFrame(g.frame);
      const next: Glide = {
        bar,
        current: { ...target },
        target,
        scrollTarget: null,
        lastScroll: 0,
        lastMove: 0,
        tau: GLIDE_TAU,
        frame: 0,
        time: 0,
      };
      glideRef.current = next;
      paint(next);
      return;
    }
    const now = performance.now();
    const interval = now - g.lastMove;
    g.lastMove = now;
    // Tighten the chase to the repeat rate of a held key, so the bar never trails by more than
    // about one row however fast the repeat is set
    // (長押し時はリピート間隔に合わせて追従を速め、バーの遅れを常に約1行以内に抑える)
    g.tau = interval < REPEAT_INTERVAL ? Math.max(4, Math.min(GLIDE_TAU, interval * 0.5)) : GLIDE_TAU;
    g.target = target;
    g.current.w = target.w;
    g.current.h = target.h;
    run(g);
  }, [run]);

  /** Scrolls just enough to show [start, end], and returns whether the list can glide there. */
  const reveal = useCallback((start: number, end: number, animate: boolean): boolean => {
    const el = scrollRef.current;
    if (!el) return false;
    const g = glideRef.current;
    const gliding = g !== null && g.scrollTarget !== null;
    // Aim from where the list is heading, not where it is, so quick presses add up
    // (移動中の位置ではなく行き先を基準にして、連打ぶんを正しく積み上げる)
    const base = gliding ? g.scrollTarget! : el.scrollTop;
    let next = base;
    if (start < base) next = start;
    else if (end > base + el.clientHeight) next = end - el.clientHeight;
    next = Math.max(0, next);
    if (next === base) return true;

    // Gliding across more than a screen would only blur rows past, so cut there instead
    // (1画面を超える移動は行が流れるだけで見えないため、直接移動する)
    const far = Math.abs(next - el.scrollTop) > el.clientHeight;
    if (!g || !animate || far || prefersReducedMotion()) {
      if (g) g.scrollTarget = null;
      el.scrollTop = next;
      return false;
    }
    if (!gliding) g.lastScroll = el.scrollTop;
    g.scrollTarget = next;
    run(g);
    return true;
  }, [scrollRef, run]);

  return { moveBar, reveal };
}
