// Browser-side helper for POST /api/scan with graceful handling of every failure mode.
import type { ScanReport } from "./types";
import { parseScanReport } from "./validate";

export type ScanErrorKind = "offline" | "timeout" | "network" | "rate-limit" | "invalid" | "blocked" | "unreachable" | "server" | "cancelled";

export interface ScanFailure {
  kind: ScanErrorKind;
  title: string;
  message: string;
  retryable: boolean;
  retryAfterSec?: number;
}

export type ScanOutcome = { ok: true; report: ScanReport } | { ok: false; error: ScanFailure };

/** Client-side ceiling. The server budgets ~9 s per scan; this leaves room for cold starts. */
export const CLIENT_TIMEOUT_MS = 25_000;

const fail = (kind: ScanErrorKind, title: string, message: string, retryable: boolean, retryAfterSec?: number): ScanOutcome => ({
  ok: false,
  error: { kind, title, message, retryable, retryAfterSec },
});

export async function requestScan(target: string, opts: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<ScanOutcome> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return fail("offline", "You're offline", "Check your internet connection, then try again.", true);
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, opts.timeoutMs ?? CLIENT_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  opts.signal?.addEventListener("abort", onExternalAbort);

  let res: Response;
  let text: string;
  try {
    res = await fetch("/api/scan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ target, confirmed: true }),
      signal: controller.signal,
    });
    text = await res.text();
  } catch {
    if (timedOut) return fail("timeout", "The scan timed out", "The scan didn't finish in time. The site may be slow, or the server is busy. Try again in a moment.", true);
    if (opts.signal?.aborted) return fail("cancelled", "Scan cancelled", "You cancelled the scan.", true);
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return fail("offline", "You're offline", "Your connection dropped during the scan. Reconnect and try again.", true);
    }
    return fail("network", "Couldn't reach the scan service", "The request didn't get through. Check your connection, or make sure the app server is running.", true);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onExternalAbort);
  }

  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON — typically a platform error page (e.g. a gateway timeout from the host).
  }
  const apiMessage = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : null;

  if (res.ok) {
    const report = parseScanReport(body);
    return report ? { ok: true, report } : fail("server", "Unexpected response", "The scan service returned data this page couldn't read. Try again.", true);
  }

  switch (res.status) {
    case 429: {
      const retryAfter = Number(res.headers.get("retry-after")) || 60;
      return fail("rate-limit", "Too many scans", apiMessage ?? "Please wait a minute before scanning again.", true, retryAfter);
    }
    case 400:
    case 415:
      return fail("invalid", "Check the address", apiMessage ?? "That domain or URL couldn't be used.", false);
    case 422:
      return fail("blocked", "This address can't be scanned", apiMessage ?? "Private, internal, or unresolvable addresses can't be scanned.", false);
    case 504:
      return fail("timeout", "The site took too long", apiMessage ?? "The site didn't respond in time. It may be down or very slow.", true);
    case 502:
      return fail("unreachable", "Couldn't scan the site", apiMessage ?? "The site couldn't be reached.", true);
    default:
      return fail("server", "Something went wrong", apiMessage ?? `The scan service returned an error (HTTP ${res.status}). Try again shortly.`, true);
  }
}
