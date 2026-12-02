// Server-only module. Orchestrates a passive scan inside a fixed time budget.
// Requests made: 1 GET of the page (+ its redirects), 1 GET of http://host/
// (redirects only, no body), up to 8 HEAD/GET probes of same-site URLs found in
// the page, and 2–3 DNS TXT lookups. No payloads, fuzzing, or crawling.
import { buildChecks, scoreChecks, type HttpProbe, type Observations } from "./checks";
import { lookupEmailRecords } from "./dns-checks";
import { extractSampleUrls } from "./html";
import { BlockedTargetError } from "./network-guard";
import { Budget, fetchFollowing, friendlyError, isConnectionError, type FollowResult } from "./http";
import { REPORT_VERSION, type LinkSample, type ScanReport } from "./types";

export const SCAN_BUDGET_MS = 9_000; // fits a 10 s serverless limit with headroom
const MAIN_TIMEOUT_MS = 6_000;
const PROBE_TIMEOUT_MS = 3_500;
const DNS_TIMEOUT_MS = 2_500;

async function fetchMain(target: URL, allowHttpFallback: boolean, budget: Budget, notes: string[]): Promise<FollowResult> {
  try {
    return await fetchFollowing(target, { method: "GET", readBody: true, timeoutMs: () => budget.remaining(MAIN_TIMEOUT_MS) });
  } catch (err) {
    // Domain typed without a scheme and HTTPS isn't working: see if plain HTTP is.
    if (allowHttpFallback && target.protocol === "https:" && isConnectionError(err) && budget.remaining() > 2_000) {
      const httpUrl = new URL(target);
      httpUrl.protocol = "http:";
      const result = await fetchFollowing(httpUrl, { method: "GET", readBody: true, timeoutMs: () => budget.remaining(MAIN_TIMEOUT_MS) });
      notes.push(`HTTPS failed (${friendlyError(err).message}); results are for the plain-HTTP version.`);
      return result;
    }
    throw err;
  }
}

async function probeHttpRedirect(hostname: string, budget: Budget): Promise<HttpProbe> {
  try {
    const r = await fetchFollowing(new URL(`http://${hostname}/`), {
      method: "GET",
      readBody: false,
      maxRedirects: 5,
      timeoutMs: () => budget.remaining(PROBE_TIMEOUT_MS),
    });
    return { ok: true, chain: r.chain, finalUrl: r.final.url.toString(), status: r.final.status };
  } catch (err) {
    return { ok: false, error: friendlyError(err).message.replace(/\.$/, "") };
  }
}

async function probeUrl(url: URL, kind: LinkSample["kind"], budget: Budget): Promise<LinkSample> {
  const started = Date.now();
  const opts = { readBody: false, maxRedirects: 3, timeoutMs: () => budget.remaining(PROBE_TIMEOUT_MS) };
  try {
    let r = await fetchFollowing(url, { ...opts, method: "HEAD" });
    // Many servers mishandle HEAD; confirm failures with a GET (body is not read).
    if (r.final.status >= 400 && budget.remaining() > 500) r = await fetchFollowing(url, { ...opts, method: "GET" });
    const status = r.final.status;
    return { url: url.toString(), kind, status, ok: status < 400, ms: Date.now() - started };
  } catch (err) {
    const skipped = err instanceof BlockedTargetError;
    return { url: url.toString(), kind, status: null, ok: false, skipped, ms: Date.now() - started, error: friendlyError(err).message.replace(/\.$/, "") };
  }
}

export async function runScan(target: URL, opts: { allowHttpFallback: boolean }): Promise<ScanReport> {
  const started = Date.now();
  const budget = new Budget(SCAN_BUDGET_MS);
  const notes: string[] = [];

  // DNS checks don't depend on the page, so start them immediately.
  const emailPromise = lookupEmailRecords(target.hostname, DNS_TIMEOUT_MS).catch(() => null);

  const main = await fetchMain(target, opts.allowHttpFallback, budget, notes);
  const page = main.final;
  const finalUrl = page.url;
  if (page.bodyTruncated) notes.push("Only the first 512 KB of HTML was inspected.");

  const { links, assets } = extractSampleUrls(page.body, finalUrl);
  const [httpProbe, linkSamples, email] = await Promise.all([
    probeHttpRedirect(target.hostname, budget),
    Promise.all([...links.map((u) => probeUrl(u, "link", budget)), ...assets.map((u) => probeUrl(u, "asset", budget))]),
    emailPromise,
  ]);

  const observations: Observations = {
    target,
    finalUrl,
    status: page.status,
    headers: page.headers,
    body: page.body,
    ttfbMs: page.ttfbMs,
    redirectMs: Math.max(0, main.totalMs - page.totalMs),
    httpProbe,
    linkSamples,
    email,
  };

  const checks = buildChecks(observations);
  const { score, grade, summary } = scoreChecks(checks);

  const responseHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(page.headers)) {
    if (k === "set-cookie" || v === undefined) continue;
    responseHeaders[k] = Array.isArray(v) ? v.join(", ") : v;
  }
  const cookieCount = page.headers["set-cookie"]?.length ?? 0;
  if (cookieCount) responseHeaders["set-cookie"] = `(${cookieCount} cookie${cookieCount === 1 ? "" : "s"}; values hidden)`;

  return {
    version: REPORT_VERSION,
    id: crypto.randomUUID(),
    target: target.toString(),
    finalUrl: finalUrl.toString(),
    hostname: target.hostname,
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    httpStatus: page.status,
    score,
    grade,
    summary,
    timing: { ttfbMs: page.ttfbMs, htmlLoadMs: page.totalMs, redirectMs: observations.redirectMs },
    redirects: main.chain,
    linkSamples,
    checks,
    responseHeaders,
    notes,
  };
}
