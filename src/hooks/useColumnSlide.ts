import { useLayoutEffect, useRef } from "react";
import { prefersReducedMotion } from "../utils/motion";
import { parentOf } from "../utils/path";

const SLIDE_MS = 240;
const MIN_SLIDE_MS = 90;
// Fast start, long settle: the new list is readable almost at once
// (出だしを速く、止まり際を長くして、新しい一覧がすぐ読めるようにする)
const EASE_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";
// Used where no list carries over between columns (grid and preview mode)
// (列の間で一覧が引き継がれないグリッド・プレビューモードでの移動量)
const NUDGE_PX = 40;

const ACTIVE_BAR = "rgb(37 99 235 / 0.8)";
const INACTIVE_BAR = "rgb(63 63 70 / 0.6)";

/**
 * Slides the columns sideways when the listed directory changes.
 *
 * Entering a folder turns the current list into the parent column, so that list starts where
 * it just was and travels to its new place; going up is the reverse. The keys never wait for it.
 * (フォルダに入ると今の一覧が親カラムになるので、元の位置から新しい位置へ動かして見せる。
 *  戻るときはその逆。キー操作はアニメーションを待たない)
 */
export function useColumnSlide(
  containerRef: React.RefObject<HTMLElement | null>,
  listedPath: string,
  hasAllColumns: boolean
) {
  const prevPathRef = useRef("");
  const lastSlideRef = useRef(0);
  const runningRef = useRef<Animation[]>([]);

  useLayoutEffect(() => {
    const prevPath = prevPathRef.current;
    prevPathRef.current = listedPath;
    const container = containerRef.current;
    if (!container || !prevPath || prevPath === listedPath || prefersReducedMotion()) return;

    const direction =
      parentOf(listedPath) === prevPath ? 1 : parentOf(prevPath) === listedPath ? -1 : 0;
    const now = performance.now();
    // Shorten to the pace of the presses so a held h/l stays in step with the keys
    // (h/lの連打や長押しに遅れないよう、押す間隔に合わせて短くする)
    const duration = Math.min(SLIDE_MS, Math.max(MIN_SLIDE_MS, (now - lastSlideRef.current) * 0.8));
    lastSlideRef.current = now;

    const columns = Array.from(container.children) as HTMLElement[];
    // Pick up from wherever an unfinished slide had got to, so it never snaps back
    // (前のスライドの途中なら、その位置から続けて動きが飛ばないようにする)
    const carried = new DOMMatrix(getComputedStyle(columns[columns.length - 1]).transform).m41;
    runningRef.current.forEach((a) => a.cancel());
    runningRef.current = [];
    const play = (el: Element, frames: Keyframe[], options: KeyframeAnimationOptions = {}) => {
      runningRef.current.push(el.animate(frames, { duration, easing: EASE_OUT, ...options }));
    };

    if (direction === 0) {
      columns.forEach((el) => play(el, [{ opacity: 0 }, { opacity: 1 }], { easing: "ease-out", duration: 140 }));
      return;
    }

    const distance = hasAllColumns ? columns[0].offsetWidth : NUDGE_PX;
    const limit = distance * 1.3;
    const from = Math.max(-limit, Math.min(limit, direction * distance + carried));
    // The one column whose list was already on screen stays solid; the rest fade in
    // (すでに見えていた一覧だけは濃さを保ち、新しく現れる列はフェードインさせる)
    const continuing = hasAllColumns ? (direction === 1 ? 0 : 1) : -1;
    columns.forEach((el, i) => {
      play(el, [{ transform: `translateX(${from}px)` }, { transform: "translateX(0)" }]);
      if (i !== continuing) play(el, [{ opacity: 0 }, { opacity: 1 }], { easing: "ease-out", duration: duration * 0.7 });
    });
    const bar = columns[continuing]?.querySelector("[data-cursor-bar] > div");
    if (bar) {
      const colors = [ACTIVE_BAR, INACTIVE_BAR];
      if (direction === -1) colors.reverse();
      play(bar, colors.map((backgroundColor) => ({ backgroundColor })), { easing: "ease-out" });
    }
  }, [listedPath]);
}
