import type React from "react";
import { invoke } from "@tauri-apps/api/core";
import { startDrag } from "@crabnebula/tauri-plugin-drag";

// Minimum mouse movement in pixels before a mousedown becomes a drag
// (mousedownがドラッグに切り替わるまでの最小移動距離)
const DRAG_THRESHOLD = 5;

/// Turns a mousedown into a native drag of the real files once the pointer moves far enough,
/// so simple clicks still work. Every draggable surface goes through here: an element left to
/// the WebView's own drag would hand the drop target its data URL instead of the file.
/// (WebView標準のドラッグに任せるとファイルではなくdata URLが渡るため、ドラッグ可能な要素は全てここを通す)
export function beginFileDrag(
  e: React.MouseEvent,
  paths: string[],
  callbacks: { onStart?: () => void; onEnd?: () => void } = {},
) {
  // Only left button triggers drag (左ボタンのみドラッグ対象)
  if (e.button !== 0) return;
  // Dragging inside the rename input selects text; it must not carry the file away
  // (リネーム入力欄でのドラッグは文字選択なので、ファイルのドラッグにしない)
  if ((e.target as Element).closest("input")) return;

  const startX = e.clientX;
  const startY = e.clientY;
  let dragging = false;
  let released = false;

  const cleanup = () => {
    document.removeEventListener("mousemove", onMouseMove);
    document.removeEventListener("mouseup", onMouseUp);
  };

  const onMouseUp = () => {
    released = true;
    cleanup();
  };

  const onMouseMove = (moveEvent: MouseEvent) => {
    // A mouseup can go missing when the OS takes over the pointer; without this check the
    // leftover listener would start a drag on a later move with no button held
    // (OSにポインタを奪われるとmouseupが届かず、ボタンを押していない移動でドラッグが始まるのを防ぐ)
    if ((moveEvent.buttons & 1) === 0) {
      onMouseUp();
      return;
    }
    if (dragging) return;
    const dx = Math.abs(moveEvent.clientX - startX);
    const dy = Math.abs(moveEvent.clientY - startY);
    if (dx <= DRAG_THRESHOLD && dy <= DRAG_THRESHOLD) return;

    dragging = true;
    callbacks.onStart?.();
    invoke<string>("get_drag_icon_path", { path: paths[0] })
      .then((iconPath) => {
        // The icon is rendered asynchronously, so a quick flick may already be over; starting
        // now would drop the file wherever the pointer happens to be
        // (アイコン生成中にボタンが離されていたら、意図しない場所へ落とさないよう開始しない)
        if (released) return;
        return startDrag({ item: paths, icon: iconPath });
      })
      .catch((err) => console.error("Drag failed:", err))
      .finally(() => {
        cleanup();
        callbacks.onEnd?.();
      });
  };

  document.addEventListener("mousemove", onMouseMove);
  document.addEventListener("mouseup", onMouseUp);
}
