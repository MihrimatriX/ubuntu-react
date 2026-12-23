// Ubuntu's Software Updater: checks (a short progress bar), then reports the system is up to date. There is no
// package server behind the page, so there is never anything to download.
import { useEffect, useState } from "react";
import { useOS } from "../../os/store";
import type { AppProps } from "../registry";

const CHECK_MS = 2200;

export default function Updater({ windowId }: AppProps) {
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    if (!checking) return;
    const timer = setTimeout(() => setChecking(false), CHECK_MS);
    return () => clearTimeout(timer);
  }, [checking]);
  const close = () => useOS.getState().closeWindow(windowId);
  return (
    <div className="flex h-full flex-col justify-between p-6 text-sm">
      {checking ? (
        <div role="status">
          <h2 className="mb-4 text-base font-bold">Checking for updates…</h2>
          <div className="h-1.5 overflow-hidden rounded-full bg-fg/15">
            <div className="h-full origin-left bg-accent" style={{ animation: `grow ${CHECK_MS}ms ease-out both` }} />
          </div>
        </div>
      ) : (
        <div role="status">
          <h2 className="text-base font-bold">The software on this computer is up to date.</h2>
          <p className="mt-2 text-fg-dim">Ubuntu 24.04.1 LTS is supported with security updates until April 2029.</p>
        </div>
      )}
      <div className="flex justify-end gap-2">
        {!checking && (
          <button
            className="btn mr-auto"
            onClick={() => useOS.getState().openApp("settings", { args: ["system/about"] })}
          >
            Settings…
          </button>
        )}
        {!checking && (
          <button className="btn" onClick={() => setChecking(true)}>
            Check Again
          </button>
        )}
        <button autoFocus className="btn btn-accent" onClick={close}>
          {checking ? "Stop" : "OK"}
        </button>
      </div>
    </div>
  );
}
