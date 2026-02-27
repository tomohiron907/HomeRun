import type { FileEntry } from "../types";
import { cacheKeyFor } from "../hooks/useFileIcons";
import { useFilePreview } from "../hooks/useFilePreview";

const FALLBACK_DIR = "📁";
const FALLBACK_FILE = "📄";

interface Props {
  entry: FileEntry | null;
  className?: string;  // Controls width/flex of the panel; defaults to "w-64"
  icons?: Map<string, string>;  // OS icon cache from useFileIcons(); falls back to emoji while loading
}

function formatDate(timestamp: number): string {
  return new Date(timestamp * 1000).toLocaleDateString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export default function Preview({ entry, className, icons }: Props) {
  // Always call the hook; returns null immediately for non-previewable entries
  // (プレビュー非対象のエントリでも常にhookを呼ぶ — Hooksのルール遵守)
  const previewUrl = useFilePreview(entry);

  if (!entry) {
    return (
      <div className={`${className ?? "w-64"} flex items-center justify-center text-zinc-600 text-sm border-l border-zinc-700/50`}>
        No selection
      </div>
    );
  }

  return (
    <div className={`${className ?? "w-64"} p-4 text-sm border-l border-zinc-700/50 overflow-y-auto`}>
      <div className="mb-3">
        {(() => {
          if (previewUrl) {
            // Show actual file thumbnail instead of the generic type icon
            // (ファイルタイプの汎用アイコンではなく実際のサムネイルを表示する)
            return <img src={previewUrl} alt="" aria-hidden className="w-full max-h-64 object-contain rounded" />;
          }
          const url = icons?.get(cacheKeyFor(entry));
          return url ? (
            <img src={url} alt="" aria-hidden className="w-50 h-50 object-contain" />
          ) : (
            <span className="text-5xl">{entry.is_dir ? FALLBACK_DIR : FALLBACK_FILE}</span>
          );
        })()}
      </div>
      <div className="font-semibold text-zinc-100 mb-4 break-all">{entry.name}</div>

      <div className="space-y-2.5 text-zinc-400">
        <Row label="Type" value={entry.is_dir ? "Directory" : entry.extension || "File"} />
        {!entry.is_dir && <Row label="Size" value={formatSize(entry.size)} />}
        <Row label="Modified" value={formatDate(entry.modified)} />
      </div>

      <div className="mt-4 pt-4 border-t border-zinc-700/50">
        <span className="text-zinc-600 text-xs break-all">{entry.path}</span>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="shrink-0">{label}</span>
      <span className="text-zinc-300 text-right truncate">{value}</span>
    </div>
  );
}
