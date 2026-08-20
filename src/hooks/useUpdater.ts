import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getVersion } from "@tauri-apps/api/app";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

export type UpdaterState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "available"; version: string; notes: string | null }
  | { kind: "downloading"; percent: number | null }
  | { kind: "installing" }
  | { kind: "upToDate" }
  | { kind: "error"; message: string };

// StrictMode mounts effects twice in dev, which would fire the startup check twice
// (StrictModeは開発時にeffectを2回実行するため起動時チェックの二重発火を防ぐ)
let didStartupCheck = false;

export function useUpdater() {
  const [state, setState] = useState<UpdaterState>({ kind: "idle" });
  // Read from the bundle rather than a build-time constant so the number can never
  // disagree with the binary the updater is actually comparing against
  // (ビルド時定数ではなくバンドルから読むことで、アップデータが比較している実体と
  //  表示するバージョンがずれないようにする)
  const [currentVersion, setCurrentVersion] = useState<string | null>(null);
  // downloadAndInstall must be called on the very object check() returned, so it is
  // held outside state where a re-render can't drop it
  // (downloadAndInstallはcheck()が返したオブジェクト自身に対して呼ぶ必要があるため
  //  再レンダリングで失われないようstateの外に保持する)
  const updateRef = useRef<Update | null>(null);

  const runCheck = useCallback(async (manual: boolean) => {
    // A background check must stay invisible until it actually finds something;
    // only a user-initiated check reports "checking" and "up to date"
    // (自動チェックは何か見つかるまで無表示。「確認中」「最新です」は手動時のみ)
    if (manual) setState({ kind: "checking" });
    try {
      const update = await check();
      updateRef.current = update;
      if (update) {
        setState({ kind: "available", version: update.version, notes: update.body ?? null });
      } else if (manual) {
        setState({ kind: "upToDate" });
      }
    } catch (e) {
      // A failed background check is not worth interrupting the user over — an offline
      // Mac would otherwise show an error dialog on every launch
      // (自動チェックの失敗は通知しない。オフラインだと毎回起動時にエラーが出てしまう)
      if (manual) setState({ kind: "error", message: String(e) });
    }
  }, []);

  useEffect(() => {
    void getVersion().then(setCurrentVersion).catch(() => {});
  }, []);

  useEffect(() => {
    if (didStartupCheck) return;
    didStartupCheck = true;
    // Dev builds carry a placeholder version and the endpoint is unreachable from a
    // local machine, so the check only makes sense in a released binary
    // (開発ビルドはバージョンもエンドポイントも実運用と異なるためチェックしない)
    if (import.meta.env.DEV) return;
    void runCheck(false);
  }, [runCheck]);

  useEffect(() => {
    const unlisten = listen("check-for-updates", () => void runCheck(true));
    return () => {
      unlisten.then((f) => f());
    };
  }, [runCheck]);

  const install = useCallback(async () => {
    const update = updateRef.current;
    if (!update) return;
    setState({ kind: "downloading", percent: null });
    try {
      let total = 0;
      let received = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength ?? 0;
          received = 0;
        } else if (event.event === "Progress") {
          received += event.data.chunkLength;
          // The server may omit Content-Length, in which case a percentage would be a
          // lie; null makes the UI fall back to an indeterminate message
          // (Content-Lengthが無い場合は割合を出せないためnullで不定表示にする)
          setState({
            kind: "downloading",
            percent: total > 0 ? Math.min(100, Math.round((received / total) * 100)) : null,
          });
        } else if (event.event === "Finished") {
          setState({ kind: "installing" });
        }
      });
      await relaunch();
    } catch (e) {
      setState({ kind: "error", message: String(e) });
    }
  }, []);

  const dismiss = useCallback(() => setState({ kind: "idle" }), []);

  // Dismissing mid-download would leave the swap running with no way back to it
  // (ダウンロード中に閉じると進行状況を追えなくなるため閉じさせない)
  const isBusy = state.kind === "downloading" || state.kind === "installing";

  return {
    state,
    currentVersion,
    install,
    dismiss,
    isBusy,
    // Any visible updater state must suppress hjkl navigation underneath
    // (アップデータ表示中は下層のhjkl操作を止める)
    isModalOpen: state.kind !== "idle",
  };
}
