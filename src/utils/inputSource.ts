import { invoke } from "@tauri-apps/api/core";

// File names are mostly ASCII, so a search should not start in a Japanese input mode.
// Call this only at the moment a search opens: calling it on focus or while typing would
// undo the user's own switch back to Japanese.
// Never rejects, because a failed switch must not prevent the search from opening
// (ファイル名はほぼ半角なので、検索を日本語入力のまま始めさせない。
//  フォーカス時や入力中に呼ぶとユーザーが手動で全角に戻した操作を打ち消すため、開く瞬間だけ呼ぶこと。
//  切り替えに失敗しても検索は開けるよう、エラーは投げない)
export async function switchToAsciiInput(): Promise<void> {
  try {
    await invoke("select_ascii_input_source");
  } catch (err) {
    console.error("Failed to switch to ASCII input:", err);
  }
}
