import { useEffect, useRef, useState } from "react";
import type { LicenseState } from "../hooks/useLicense";

interface LicenseGateProps {
  status: LicenseState | null;
  error: string | null;
  isActivating: boolean;
  onActivate: (key: string) => Promise<boolean>;
  onDeactivate: () => Promise<void>;
  onPurchase: () => void;
  /** Opened from the tray menu; ignored while the app is locked (トレイメニューから開いた状態) */
  isPanelOpen: boolean;
  onClosePanel: () => void;
}

// Only nag once the trial is nearly over; before that the app stays completely quiet
// (残りわずかになるまでは何も出さない。体験を邪魔しないため)
const NAG_THRESHOLD_DAYS = 7;

export default function LicenseGate({
  status,
  error,
  isActivating,
  onActivate,
  onDeactivate,
  onPurchase,
  isPanelOpen,
  onClosePanel,
}: LicenseGateProps) {
  const [key, setKey] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const isLocked = status?.state === "trialExpired" || status?.state === "revoked";
  const isLicensed = status?.state === "licensed";
  const showModal = isLocked || isPanelOpen;
  // The licensed panel has no key field, so focusing must be skipped there
  // (ライセンス済みパネルには入力欄がないためフォーカス処理を飛ばす)
  const hasKeyField = showModal && !isLicensed;

  // rAF before focus, matching FuzzyFinder: focusing during render is a no-op
  // because the element isn't composited yet (描画前のフォーカスは効かないためrAFで遅延)
  useEffect(() => {
    if (hasKeyField) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [hasKeyField]);

  if (!status) return null;

  if (showModal) {
    return (
      // Locked state takes no backdrop click and no Escape — it must not be dismissable
      // (ロック時はバックドロップクリックもEscapeも受け付けず閉じられない)
      <div
        className="fixed inset-0 bg-black/60 flex items-center justify-center"
        style={{ zIndex: 90 }}
        onClick={isLocked ? undefined : onClosePanel}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (!isLocked && e.key === "Escape") onClosePanel();
        }}
        tabIndex={-1}
      >
        <div
          className="w-[460px] bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-5 py-4 border-b border-zinc-700">
            <h2 className="text-zinc-100 text-sm font-bold">
              {status.state === "revoked"
                ? "License no longer valid"
                : status.state === "trialExpired"
                  ? "Your trial has ended"
                  : status.state === "licensed"
                    ? "License active"
                    : "HomeRun trial"}
            </h2>
            <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
              {status.state === "revoked"
                ? "This license key can no longer be used. If this is unexpected, please contact support."
                : status.state === "trialExpired"
                  ? "Enter a license key to keep using HomeRun."
                  : status.state === "licensed"
                    ? "This Mac is activated. Thank you for your purchase."
                    : `${status.daysLeft} ${status.daysLeft === 1 ? "day" : "days"} left in your trial. Enter your license key if you already have one.`}
            </p>
          </div>

          {isLicensed ? (
            <div className="px-5 py-4 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void onDeactivate()}
                className="bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm rounded-lg px-3 py-2 border border-zinc-700"
              >
                Deactivate this Mac
              </button>
              <button
                type="button"
                onClick={onClosePanel}
                className="text-zinc-400 hover:text-zinc-200 text-sm px-3 py-2"
              >
                Close
              </button>
            </div>
          ) : (
            <form
              className="px-5 py-4 flex flex-col gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (isActivating) return;
                if (await onActivate(key)) setKey("");
              }}
            >
              <input
                ref={inputRef}
                type="text"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder="XXXXXXXX-XXXXXXXX-XXXXXXXX"
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                // stopPropagation keeps hjkl from reaching the global navigation handler
                // (hjklがグローバルのナビゲーションに届かないよう伝播を止める)
                onKeyDown={(e) => e.stopPropagation()}
                className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-600 outline-none focus:border-blue-500 font-mono"
              />

              {error && (
                <p className="text-xs text-red-400 leading-relaxed">{error}</p>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={isActivating || key.trim().length === 0}
                  className="flex-1 bg-blue-600 hover:bg-blue-500 disabled:bg-zinc-700 disabled:text-zinc-500 text-white text-sm rounded-lg px-3 py-2"
                >
                  {isActivating ? "Verifying…" : "Activate license"}
                </button>
                <button
                  type="button"
                  onClick={onPurchase}
                  className="bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm rounded-lg px-3 py-2 border border-zinc-700"
                >
                  Buy a license
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  if (status.state === "trial" && status.daysLeft <= NAG_THRESHOLD_DAYS) {
    return (
      <div
        className="absolute bottom-0 inset-x-0 flex items-center justify-center gap-2 px-3 py-1.5 bg-zinc-900/80 border-t border-zinc-700 text-xs text-zinc-400"
        style={{ zIndex: 50 }}
      >
        <span>
          Trial · {status.daysLeft} {status.daysLeft === 1 ? "day" : "days"} left
        </span>
        <button
          type="button"
          onClick={onPurchase}
          className="text-blue-400 hover:text-blue-300 underline underline-offset-2"
        >
          Buy a license
        </button>
      </div>
    );
  }

  return null;
}
