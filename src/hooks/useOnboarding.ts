import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

// Same shape as the operationBindings passed to useKeybindings, so the guide lists
// exactly the strings the key handler actually matches against
// (useKeybindingsに渡すoperationBindingsと同じ形。ハンドラが実際に見る文字列をそのまま表示する)
export type OperationKeys = {
  delete: string;
  copy: string;
  cut: string;
  paste: string;
  quick_look: string;
  rename: string;
  favorites: string;
  context_menu: string;
  new_folder: string;
  new_file: string;
  history: string;
  copy_path: string;
  grid_mode_toggle: string;
  fuzzy_finder: string;
  inline_search: string;
  open_in_terminal: string;
  actions: string;
  airdrop: string;
  toggle_select: string;
  settings: string;
};

/// Key bindings the guide shows. They come from the backend rather than being hardcoded
/// so a remapped binding is never taught incorrectly
/// (リマップされたキーを誤って教えないよう、表示するキーはバックエンドの設定から取る)
export type OnboardingKeys = {
  globalShortcut: string;
  ops: OperationKeys;
  // Sorted here rather than in the component because HashMap iteration order from Rust
  // is arbitrary and would otherwise reshuffle the jump rows on every open
  // (Rust側のHashMapは順序不定なので、開くたびに並びが変わらないようここでソートする)
  jumps: [string, string][];
};

type OnboardingDto = {
  show: boolean;
  global_shortcut: string;
  keys: OperationKeys;
  jumps: Record<string, string>;
};

// StrictMode mounts effects twice in dev, which would open the guide again right after
// it was dismissed by the first mount
// (StrictModeは開発時にeffectを2回実行するため、閉じた直後に再度開いてしまうのを防ぐ)
let didBootstrap = false;

function toKeys(dto: OnboardingDto): OnboardingKeys {
  return {
    globalShortcut: dto.global_shortcut,
    ops: dto.keys,
    jumps: Object.entries(dto.jumps).sort(([a], [b]) => a.localeCompare(b)),
  };
}

export function useOnboarding() {
  const [keys, setKeys] = useState<OnboardingKeys | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (didBootstrap) return;
    didBootstrap = true;
    invoke<OnboardingDto>("get_onboarding")
      .then((dto) => {
        setKeys(toKeys(dto));
        if (dto.show) setIsOpen(true);
      })
      .catch(() => {});
  }, []);

  // The tray menu is the entry point for looking the shortcuts up again later
  // (後からショートカットを見返すための入口はトレイメニュー)
  useEffect(() => {
    const unlisten = listen("show-onboarding", () => {
      // Re-read so a binding edited in config.toml since launch is reflected
      // (起動後にconfig.tomlを編集していても最新のキーを表示する)
      invoke<OnboardingDto>("get_onboarding")
        .then((dto) => setKeys(toKeys(dto)))
        .catch(() => {});
      setIsOpen(true);
    });
    return () => {
      unlisten.then((f) => f());
    };
  }, []);

  const close = useCallback(() => {
    setIsOpen(false);
    // Fire-and-forget: a failed write only means the guide appears once more,
    // which is preferable to blocking the user behind an error
    // (書き込み失敗時はもう一度表示されるだけなので、エラーでユーザーを止めない)
    invoke("mark_onboarding_seen").catch(() => {});
  }, []);

  return { keys, isOpen, close };
}
