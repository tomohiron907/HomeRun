import type { UpdaterState } from "../hooks/useUpdater";

type Props = {
  state: UpdaterState;
  currentVersion: string | null;
  isBusy: boolean;
  onInstall: () => void;
  onDismiss: () => void;
};

export default function UpdatePrompt({
  state,
  currentVersion,
  isBusy,
  onInstall,
  onDismiss,
}: Props) {
  if (state.kind === "idle") return null;

  const title =
    state.kind === "available"
      ? `HomeRun ${state.version} is available`
      : state.kind === "checking"
        ? "Checking for updates…"
        : state.kind === "downloading"
          ? "Downloading update…"
          : state.kind === "installing"
            ? "Installing update…"
            : state.kind === "upToDate"
              ? currentVersion
                ? `HomeRun ${currentVersion} is up to date`
                : "HomeRun is up to date"
              : "Update failed";

  return (
    <div
      className="fixed inset-0 bg-black/60 flex items-center justify-center"
      style={{ zIndex: 90 }}
      onClick={isBusy ? undefined : onDismiss}
      onKeyDown={(e) => {
        // The global hjkl handler is on window, so key events must not bubble out
        // (グローバルのhjklハンドラはwindow側にあるためイベントを外に出さない)
        e.stopPropagation();
        if (!isBusy && e.key === "Escape") onDismiss();
      }}
      tabIndex={-1}
    >
      <div
        className="w-[460px] bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-zinc-700">
          <h2 className="text-zinc-100 text-sm font-bold">{title}</h2>
          {state.kind === "available" && (
            <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
              HomeRun will restart once the update is installed.
            </p>
          )}
          {state.kind === "installing" && (
            <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
              HomeRun will restart automatically. Please don't quit the app.
            </p>
          )}
        </div>

        <div className="px-5 py-4">
          {state.kind === "available" && state.notes && (
            <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap text-xs text-zinc-300 leading-relaxed font-sans">
              {state.notes}
            </pre>
          )}

          {state.kind === "downloading" && (
            <div>
              <div className="h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-[width] duration-150"
                  style={{ width: state.percent === null ? "100%" : `${state.percent}%` }}
                />
              </div>
              <p className="mt-2 text-xs text-zinc-400">
                {state.percent === null ? "Downloading…" : `${state.percent}%`}
              </p>
            </div>
          )}

          {state.kind === "upToDate" && (
            <p className="text-xs text-zinc-400 leading-relaxed">
              You're running the latest version.
            </p>
          )}

          {state.kind === "error" && (
            <p className="text-xs text-red-400 leading-relaxed break-words">{state.message}</p>
          )}

          {/* "Check for Updates…" is the other moment a user wants the version they are
              on, so a manual check states it even when the answer is an error
              (手動チェックはバージョンを知りたい場面でもあるため、失敗時にも現行版を示す) */}
          {state.kind === "error" && currentVersion && (
            <p className="mt-2 text-xs text-zinc-500">You're running HomeRun {currentVersion}.</p>
          )}

          <div className="mt-4 flex gap-2">
            {state.kind === "available" && (
              <>
                <button
                  className="flex-1 bg-blue-600 hover:bg-blue-500 text-white text-sm rounded-lg px-3 py-2"
                  onClick={onInstall}
                >
                  Install and Restart
                </button>
                <button
                  className="bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm rounded-lg px-3 py-2 border border-zinc-700"
                  onClick={onDismiss}
                >
                  Later
                </button>
              </>
            )}
            {(state.kind === "upToDate" || state.kind === "error") && (
              <button
                className="flex-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm rounded-lg px-3 py-2 border border-zinc-700"
                onClick={onDismiss}
              >
                Close
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
