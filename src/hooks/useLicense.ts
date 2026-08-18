import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type LicenseState =
  | { state: "licensed"; expiresAt: string | null }
  | { state: "trial"; daysLeft: number }
  | { state: "trialExpired" }
  | { state: "revoked" };

// StrictMode mounts effects twice in dev, which would double every startup call into
// the credential store — and on macOS each of those raises its own authorisation dialog
// (StrictModeは開発時にeffectを2回実行するため、資格情報ストアへの起動時アクセスも
//  2倍になり、macOSではその都度許可ダイアログが出てしまう)
let didBootstrap = false;

export function useLicense() {
  const [status, setStatus] = useState<LicenseState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isActivating, setIsActivating] = useState(false);
  const [isPanelOpen, setIsPanelOpen] = useState(false);

  useEffect(() => {
    if (didBootstrap) return;
    didBootstrap = true;
    // A single call is enough: revalidate_license falls back to the local verdict when
    // no key is stored, and short-circuits without a network round trip when the last
    // check is still recent
    // (呼び出しは1回で足りる。未登録ならローカル判定にフォールバックし、
    //  直近に検証済みなら通信せずに即座に返る)
    invoke<LicenseState>("revalidate_license").then(setStatus).catch(() => {});
  }, []);

  // The app has no settings screen, so the tray menu is the only entry point for
  // managing an already-activated license
  // (設定画面がないため、有効化済みライセンスの管理入口はトレイメニューのみ)
  useEffect(() => {
    const unlisten = listen("show-license-panel", () => {
      // Re-read on open so a key activated on another Mac shows its current state
      // (開くたびに再取得し、他のMacでの操作結果を反映する)
      invoke<LicenseState>("license_status").then(setStatus).catch(() => {});
      setError(null);
      setIsPanelOpen(true);
    });
    return () => {
      unlisten.then((f) => f());
    };
  }, []);

  const closePanel = useCallback(() => setIsPanelOpen(false), []);

  const activate = useCallback(async (key: string) => {
    setError(null);
    setIsActivating(true);
    try {
      setStatus(await invoke<LicenseState>("activate_license", { key }));
      return true;
    } catch (e) {
      // Rust already returns a user-facing English message, so show it verbatim
      // (Rust側がユーザー向けの英語文言を返すのでそのまま表示する)
      setError(String(e));
      return false;
    } finally {
      setIsActivating(false);
    }
  }, []);

  const deactivate = useCallback(async () => {
    setStatus(await invoke<LicenseState>("deactivate_license"));
    // Deactivating drops back to trial/expired, which the panel itself can show,
    // so it stays open instead of leaving the user on a stale view
    // (解除後は体験版/期限切れ表示に変わるためパネルは開いたままにする)
  }, []);

  const openPurchasePage = useCallback(() => {
    invoke("open_purchase_page").catch(() => {});
  }, []);

  // Blocks the app entirely; the trial states stay usable
  // (アプリを完全にブロックする状態。試用中は使用可能のまま)
  const isLocked = status?.state === "trialExpired" || status?.state === "revoked";

  return {
    status,
    error,
    isActivating,
    activate,
    deactivate,
    openPurchasePage,
    isLocked,
    isPanelOpen,
    closePanel,
    // Any modal state must suppress hjkl navigation underneath
    // (モーダル表示中はいずれの状態でも下層のhjkl操作を止める)
    isModalOpen: isLocked || isPanelOpen,
  };
}
