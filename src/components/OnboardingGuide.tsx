import { useEffect, useRef, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import type { OnboardingKeys } from "../hooks/useOnboarding";

// Config strings use the same lowercase "cmd+shift+f" grammar that matchesKeybinding parses,
// so the mapping here mirrors that split rather than parsing a display format
// (設定値はmatchesKeybindingと同じ小文字+区切りの文法なので、その分解に合わせて記号へ変換する)
const MODIFIER_SYMBOLS: Record<string, string> = {
  cmd: "⌘",
  command: "⌘",
  meta: "⌘",
  super: "⌘",
  ctrl: "⌃",
  control: "⌃",
  alt: "⌥",
  option: "⌥",
  shift: "⇧",
};

const KEY_LABELS: Record<string, string> = {
  space: "Space",
  tab: "⇥",
  backspace: "⌫",
  delete: "⌦",
  enter: "↩",
  return: "↩",
  escape: "Esc",
  esc: "Esc",
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
  comma: ",",
};

function formatBinding(binding: string): string {
  const parts = binding.toLowerCase().split("+").filter(Boolean);
  const key = parts.pop() ?? "";
  const modifiers = parts.map((p) => MODIFIER_SYMBOLS[p] ?? p.toUpperCase()).join("");
  return modifiers + (KEY_LABELS[key] ?? key.toUpperCase());
}

function Key({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-md bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] font-medium font-sans whitespace-nowrap">
      {children}
    </kbd>
  );
}

// "/" is rendered as a plain separator rather than a key cap, so a row can offer the
// hjkl binding and its arrow-key equivalent without looking like a chord
// (hjklと矢印キーの併記が同時押しに見えないよう、"/"だけはキーキャップにせず区切りとして描画する)
function Row({ keys, label }: { keys: string[]; label: string }) {
  return (
    <div className="flex items-start gap-2.5 py-[3px]">
      <div className="w-[86px] shrink-0 flex justify-end items-center gap-1">
        {keys.map((k, i) =>
          k === "/" ? (
            <span key={i} className="text-[11px] text-zinc-600">/</span>
          ) : (
            <Key key={i}>{k}</Key>
          ),
        )}
      </div>
      <span className="text-[11px] text-zinc-400 leading-[22px]">{label}</span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-4 last:mb-0">
      <h3 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">
        {title}
      </h3>
      {children}
    </div>
  );
}

type Props = {
  keys: OnboardingKeys | null;
  isOpen: boolean;
  onClose: () => void;
};

export function OnboardingGuide({ keys, isOpen, onClose }: Props) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  // This panel is the in-window "what is this app" surface, so it carries the version
  // for users who never open the menu bar icon
  // (ウィンドウ内でアプリの説明にあたる画面のため、メニューバーを開かない人向けに
  //  バージョンもここに出す)
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    void getVersion().then(setVersion).catch(() => {});
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    // Focus after paint so the key handler below receives Esc/Enter without a click first
    // (描画後にフォーカスすることで、クリックせずにEsc/Enterで閉じられるようにする)
    const id = requestAnimationFrame(() => buttonRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [isOpen]);

  if (!isOpen || !keys) return null;

  const ops = keys.ops;

  return (
    <div
      className="fixed inset-0 bg-black/60 flex items-center justify-center"
      style={{ zIndex: 90 }}
      onClick={onClose}
      // The hjkl handler listens on document, so every key inside the guide is stopped here
      // (hjklハンドラはdocumentで待ち受けているため、ガイド内のキーはここで止める)
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape" || e.key === "Enter") {
          e.preventDefault();
          onClose();
        }
      }}
      tabIndex={-1}
    >
      <div
        className="w-[720px] max-w-[92vw] bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-zinc-700 flex items-baseline justify-between gap-4">
          <h2 className="text-zinc-100 text-sm font-bold">Keyboard Guide</h2>
          <span className="text-[11px] text-zinc-500">
            <kbd className="text-zinc-300">{formatBinding(keys.globalShortcut)}</kbd> shows or hides
            HomeRun from anywhere
          </span>
        </div>

        <div className="px-5 py-4 max-h-[70vh] overflow-y-auto grid grid-cols-2 gap-x-6">
          <div>
            <Section title="Move around">
              <Row keys={["H", "/", "←"]} label="Go to the parent folder" />
              <Row keys={["L", "/", "→"]} label="Enter folder, or open file" />
              <Row keys={["J", "/", "↓"]} label="Move down" />
              <Row keys={["K", "/", "↑"]} label="Move up" />
              <Row keys={["↩"]} label="Open in the default app" />
              <Row keys={["⇧↩"]} label="Open with another app…" />
              <Row keys={["Esc"]} label="Clear selection or clipboard, or hide" />
            </Section>

            {keys.jumps.length > 0 && (
              <Section title="Jump — press G, then">
                {keys.jumps.map(([key, path]) => (
                  <Row key={key} keys={["G", key.toUpperCase()]} label={path} />
                ))}
              </Section>
            )}

            <Section title="Find">
              <Row keys={[formatBinding(ops.inline_search)]} label="Filter this folder by name" />
              <Row keys={[formatBinding(ops.fuzzy_finder)]} label="Search files everywhere" />
              <Row keys={[formatBinding(ops.favorites)]} label="Favorites" />
              <Row keys={[formatBinding(ops.history)]} label="Recently visited folders" />
            </Section>
          </div>

          <div>
            <Section title="View">
              <Row keys={[formatBinding(ops.quick_look)]} label="Quick Look preview" />
              <Row keys={[formatBinding(ops.grid_mode_toggle)]} label="Thumbnail grid view" />
            </Section>

            <Section title="In grid view">
              <Row keys={["H", "L"]} label="Move left / right" />
              <Row keys={["J", "K"]} label="Move a row down / up" />
              <Row keys={["⇧H", "⇧L"]} label="Parent folder / enter folder" />
            </Section>

            <Section title="Select several to drag">
              <Row keys={[formatBinding(ops.toggle_select)]} label="Select or unselect this item" />
              <Row keys={["⇧J", "⇧K"]} label="Extend the selection" />
            </Section>

            <Section title="Files">
              <Row keys={[formatBinding(ops.new_file)]} label="New file" />
              <Row keys={[formatBinding(ops.new_folder)]} label="New folder" />
              <Row keys={[formatBinding(ops.rename)]} label="Rename" />
              <Row keys={[formatBinding(ops.copy)]} label="Copy" />
              <Row keys={[formatBinding(ops.cut)]} label="Cut" />
              <Row keys={[formatBinding(ops.paste)]} label="Paste" />
              <Row keys={[formatBinding(ops.delete)]} label="Move to Trash" />
              <Row keys={[formatBinding(ops.copy_path)]} label="Copy path" />
              <Row keys={[formatBinding(ops.airdrop)]} label="Share with AirDrop" />
            </Section>

            <Section title="More">
              <Row keys={[formatBinding(ops.context_menu)]} label="Context menu" />
              <Row keys={[formatBinding(ops.actions)]} label="Actions menu" />
              <Row keys={[formatBinding(ops.open_in_terminal)]} label="Open folder in Terminal" />
              <Row keys={[formatBinding(ops.settings)]} label="Edit settings" />
            </Section>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-zinc-700 flex items-center justify-between gap-4">
          <p className="text-[11px] text-zinc-500">
            {version && <span className="text-zinc-400">HomeRun {version} · </span>}
            Every key can be remapped in Settings. Reopen this guide anytime from the menu bar icon.
          </p>
          <button
            ref={buttonRef}
            className="shrink-0 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs rounded-lg px-4 py-1.5"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export default OnboardingGuide;
