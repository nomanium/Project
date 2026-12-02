"use client";

import { useEffect, useState } from "react";
import type { ScanFailure } from "@/lib/scan-client";

const icons: Record<ScanFailure["kind"], string> = {
  offline: "📡",
  timeout: "⏱",
  network: "🔌",
  "rate-limit": "⏳",
  invalid: "✎",
  blocked: "⛔",
  unreachable: "🌐",
  server: "⚠",
  cancelled: "↺",
};

export default function ErrorAlert({ error, onRetry, onDismiss }: { error: ScanFailure; onRetry?: () => void; onDismiss?: () => void }) {
  const [wait, setWait] = useState(error.retryAfterSec ?? 0);

  useEffect(() => {
    setWait(error.retryAfterSec ?? 0);
    if (!error.retryAfterSec) return;
    const t = setInterval(() => setWait((w) => (w <= 1 ? (clearInterval(t), 0) : w - 1)), 1000);
    return () => clearInterval(t);
  }, [error]);

  const tone = error.kind === "cancelled" ? "border-slate-200 bg-slate-50 text-slate-800" : "border-rose-200 bg-rose-50 text-rose-900";

  return (
    <div role="alert" className={`flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-start ${tone}`}>
      <span className="text-xl leading-none" aria-hidden>
        {icons[error.kind]}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{error.title}</p>
        <p className="mt-0.5 text-sm opacity-90">{error.message}</p>
      </div>
      <div className="flex shrink-0 gap-2">
        {error.retryable && onRetry && (
          <button
            type="button"
            onClick={onRetry}
            disabled={wait > 0}
            className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {wait > 0 ? `Retry in ${wait}s` : "Try again"}
          </button>
        )}
        {onDismiss && (
          <button type="button" onClick={onDismiss} className="rounded-md px-3 py-1.5 text-sm font-medium hover:bg-black/5">
            Dismiss
          </button>
        )}
      </div>
    </div>
  );
}
