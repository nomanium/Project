import { NextResponse } from "next/server";
import { friendlyError } from "@/lib/http";
import { assertPublicHost } from "@/lib/network-guard";
import { runScan } from "@/lib/scanner";
import type { ScanErrorBody, ScanReport } from "@/lib/types";
import { hasExplicitScheme, normalizeTarget } from "@/lib/url";

export const runtime = "nodejs"; // needs node:dns, node:http(s)
export const dynamic = "force-dynamic";
export const maxDuration = 15; // seconds; the scan itself is budgeted to ~9 s

// Tiny in-memory rate limit (per instance). Fine for a demo; use a shared store in production.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 10;
const hits = new Map<string, number[]>();

function rateLimited(key: string): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5_000) hits.clear(); // keep memory bounded
  return recent.length > MAX_PER_WINDOW;
}

const json = <T,>(body: T, status = 200, extra: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { "cache-control": "no-store", ...extra } });

export async function POST(request: Request): Promise<NextResponse<ScanReport | ScanErrorBody>> {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
  if (rateLimited(ip)) return json({ error: "Too many scans. Please wait a minute and try again." }, 429, { "retry-after": "60" });

  if (!request.headers.get("content-type")?.includes("application/json")) {
    return json({ error: "Send a JSON body: { \"target\": \"example.com\", \"confirmed\": true }." }, 415);
  }

  let body: { target?: unknown; confirmed?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }

  if (typeof body.target !== "string") return json({ error: "Enter a domain or URL." }, 400);
  if (body.confirmed !== true) {
    return json({ error: "Please confirm you own this site or have permission to check it." }, 400);
  }

  // 1. Normalize + syntactic validation (scheme, port, credentials, localhost).
  let target: URL;
  try {
    target = normalizeTarget(body.target);
  } catch (err) {
    return json({ error: (err as Error).message }, 400);
  }

  // 2. Resolve and block private/internal/metadata addresses before any request.
  //    (Every connection — including redirects and link probes — is re-checked at connect time.)
  try {
    await assertPublicHost(target.hostname);
  } catch (err) {
    const { message, status } = friendlyError(err);
    return json({ error: message }, status);
  }

  // 3. Run the passive scan.
  try {
    const report = await runScan(target, { allowHttpFallback: !hasExplicitScheme(body.target) });
    return json(report);
  } catch (err) {
    const { message, status } = friendlyError(err);
    return json({ error: message }, status);
  }
}

export function GET() {
  return json({ error: "Use POST with a JSON body: { \"target\": \"example.com\", \"confirmed\": true }." }, 405);
}
