import { useEffect, useRef } from "react";
import type { FileEntry } from "../types";

const FALLBACK_DIR = "󰉋";
const FALLBACK_FILE = "󰈙";

export interface FlyingItemData {
    id: number;
    entry: FileEntry;
    iconUrl?: string;
    sourceRect: DOMRect;
    targetX: number;
    targetY: number;
}

interface Props {
    items: FlyingItemData[];
    onComplete: (id: number) => void;
}

// Overlay layer that renders translucent "ghost" clones flying from source to target position.
// Uses the Web Animations API so transform+opacity run on the compositor thread for 60 fps.
// (ソースからターゲットへ飛ぶ半透明ゴーストクローンを描画するオーバーレイ。
//  Web Animations APIでtransform+opacityをコンポジタースレッドで実行し60fpsを確保する)
export default function FlyingClone({ items, onComplete }: Props) {
    if (items.length === 0) return null;
    return (
        <div className="fixed inset-0 z-[100] pointer-events-none">
            {items.map((item) => (
                <Clone key={item.id} item={item} onComplete={() => onComplete(item.id)} />
            ))}
        </div>
    );
}

function Clone({ item, onComplete }: { item: FlyingItemData; onComplete: () => void }) {
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const el = ref.current;
        if (!el) return;

        const sx = item.sourceRect.left;
        const sy = item.sourceRect.top;
        const tx = item.targetX;
        const ty = item.targetY;

        const anim = el.animate(
            [
                {
                    transform: `translate(${sx}px, ${sy}px) scale(1)`,
                    opacity: 0.95,
                },
                {
                    transform: `translate(${tx}px, ${ty}px) scale(0.65)`,
                    opacity: 0.3,
                },
            ],
            {
                duration: 350,
                easing: "cubic-bezier(0.4, 0, 0.2, 1)",
                fill: "forwards",
            }
        );

        anim.onfinish = onComplete;
        return () => anim.cancel();
    }, []);

    return (
        <div
            ref={ref}
            style={{ width: item.sourceRect.width }}
        >
            <div className="flex items-center gap-2 px-3 py-1 text-sm bg-zinc-800/80 rounded-lg border border-zinc-500/50 text-zinc-200 shadow-xl backdrop-blur-sm">
                {item.iconUrl ? (
                    <img src={item.iconUrl} alt="" className="w-4 h-4 shrink-0 object-contain" />
                ) : (
                    <span className="text-base leading-none shrink-0">
                        {item.entry.is_dir ? FALLBACK_DIR : FALLBACK_FILE}
                    </span>
                )}
                <span className="flex-1 truncate">{item.entry.name}</span>
            </div>
        </div>
    );
}
