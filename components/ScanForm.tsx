"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { requestScan, type ScanFailure } from "@/lib/scan-client";
import { saveScan } from "@/lib/storage";
import { normalizeTarget } from "@/lib/url";
import ErrorAlert from "./ErrorAlert";
import { Spinner } from "./ui";

function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

export default function ScanForm() {
  const router = useRouter();
  const online = useOnline();
  const [target, setTarget] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [inputError, setInputError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<ScanFailure | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!loading) return;
    setElapsed(0);
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [loading]);

  // Cancel an in-flight scan if the user navigates away.
  useEffect(() => () => abortRef.current?.abort(), []);

  async function runScan() {
    setInputError(null);
    setScanError(null);
    try {
      normalizeTarget(target);
    } catch (err) {
      setInputError((err as Error).message);
      return;
    }
    if (!confirmed) {
      setInputError("Please confirm you own this site or have permission to check it.");
      return;
    }

    setLoading(true);
    abortRef.current = new AbortController();
    const outcome = await requestScan(target, { signal: abortRef.current.signal });
    setLoading(false);

    if (outcome.ok) {
      saveScan(outcome.report);
      router.push(`/scan/${outcome.report.id}`);
    } else if (outcome.error.kind === "invalid" || outcome.error.kind === "blocked") {
      setInputError(outcome.error.message);
    } else {
      setScanError(outcome.error);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!loading) void runScan();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      {!online && (
        <p role="status" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          📡 You appear to be offline. Scans need an internet connection.
        </p>
      )}

      <div>
        <label htmlFor="target" className="block text-sm font-medium text-slate-700">
          Domain or URL
        </label>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row">
          <input
            id="target"
            type="text"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="example.com"
            value={target}
            onChange={(e) => {
              setTarget(e.target.value);
              setInputError(null);
            }}
            disabled={loading}
            aria-invalid={!!inputError}
            aria-describedby={inputError ? "target-error" : undefined}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-base outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200 disabled:bg-slate-50 sm:text-sm"
          />
          {loading ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Spinner /> Cancel
            </button>
          ) : (
            <button
              type="submit"
              disabled={!online}
              className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium whitespace-nowrap text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Run demo scan
            </button>
          )}
        </div>
        {inputError && (
          <p id="target-error" role="alert" className="mt-2 text-sm text-rose-700">
            {inputError}
          </p>
        )}
      </div>

      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} disabled={loading} className="mt-0.5 h-4 w-4 rounded border-slate-300" />
        <span>I own this site or have permission to run passive checks against it.</span>
      </label>

      {loading && (
        <p role="status" aria-live="polite" className="text-sm text-slate-500">
          Scanning… {elapsed}s{elapsed >= 8 ? " · slow sites can take up to ~15 seconds" : ""}
        </p>
      )}

      {scanError && <ErrorAlert error={scanError} onRetry={() => void runScan()} onDismiss={() => setScanError(null)} />}
    </form>
  );
}
