// Server-only module. Minimal, bounded HTTP client built on node:http(s) so that
// every socket goes through guardedLookup (connect-time SSRF protection) and so
// we can measure time-to-first-byte precisely.
import http from "node:http";
import https from "node:https";
import type net from "node:net";
import zlib from "node:zlib";
import { assertPublicHost, BlockedTargetError, guardedLookup } from "./network-guard";

export const USER_AGENT = "SiteCheckDemo/0.2 (+passive security check; demo)";
const DEFAULT_MAX_BODY = 512 * 1024;

export interface HttpResponse {
  url: URL;
  status: number;
  headers: http.IncomingHttpHeaders;
  ttfbMs: number; // request start (incl. DNS/TCP/TLS) → response headers
  totalMs: number; // request start → body read (or headers, if body not read)
  body: string;
  bodyTruncated: boolean;
}

export interface RequestOptions {
  method?: "GET" | "HEAD";
  timeoutMs: number;
  readBody?: boolean;
  maxBodyBytes?: number;
}

/** A single request. Never follows redirects. */
export function httpRequest(url: URL, opts: RequestOptions): Promise<HttpResponse> {
  const { method = "GET", timeoutMs, readBody = false, maxBodyBytes = DEFAULT_MAX_BODY } = opts;

  return new Promise((resolve, reject) => {
    if (timeoutMs <= 0) {
      reject(Object.assign(new Error("Scan time budget exhausted."), { code: "ETIMEDOUT" }));
      return;
    }
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    let settled = false;
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    const client = url.protocol === "https:" ? https : http;
    const req = client.request(
      url,
      {
        method,
        agent: false, // no keep-alive sockets lingering in serverless
        lookup: guardedLookup as unknown as net.LookupFunction,
        headers: {
          "user-agent": USER_AGENT,
          accept: "text/html,application/xhtml+xml,*/*;q=0.8",
          "accept-encoding": "gzip, deflate, br",
          "accept-language": "en",
        },
      },
      (res) => {
        const ttfbMs = elapsed();
        const status = res.statusCode ?? 0;
        const base = { url, status, headers: res.headers, ttfbMs };
        const contentType = String(res.headers["content-type"] ?? "");
        const isRedirect = status >= 300 && status < 400;

        if (!readBody || method === "HEAD" || isRedirect || !/html|xml/i.test(contentType)) {
          res.destroy();
          settle(() => resolve({ ...base, totalMs: ttfbMs, body: "", bodyTruncated: false }));
          return;
        }

        const encoding = String(res.headers["content-encoding"] ?? "").toLowerCase();
        let stream: NodeJS.ReadableStream = res;
        if (encoding.includes("gzip")) stream = res.pipe(zlib.createGunzip());
        else if (encoding.includes("br")) stream = res.pipe(zlib.createBrotliDecompress());
        else if (encoding.includes("deflate")) stream = res.pipe(zlib.createInflate());

        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        const done = () =>
          settle(() => {
            res.destroy();
            const body = Buffer.concat(chunks).subarray(0, maxBodyBytes).toString("utf8");
            resolve({ ...base, totalMs: elapsed(), body, bodyTruncated: truncated });
          });

        stream.on("data", (chunk: Buffer) => {
          if (settled) return;
          chunks.push(chunk);
          size += chunk.length;
          if (size >= maxBodyBytes) {
            truncated = true;
            done();
          }
        });
        stream.on("end", done);
        stream.on("error", done); // keep whatever was decoded so far
        res.on("error", done);
      },
    );

    const timer = setTimeout(() => {
      req.destroy(Object.assign(new Error(`Request to ${url.host} timed out.`), { code: "ETIMEDOUT" }));
    }, timeoutMs);

    req.on("error", (err) => settle(() => reject(err)));
    req.end();
  });
}

export interface RedirectHop {
  url: string;
  status: number;
  location: string;
}

export interface FollowResult {
  final: HttpResponse;
  chain: RedirectHop[];
  totalMs: number;
}

/** Validate a URL before any request to it: scheme, port, and host. */
export async function assertFetchable(url: URL): Promise<void> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new BlockedTargetError(`Blocked redirect to unsupported scheme ${url.protocol}`);
  }
  if (url.username || url.password) throw new BlockedTargetError("Blocked URL containing credentials.");
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new BlockedTargetError(`Blocked request to non-standard port ${url.port}.`);
  }
  await assertPublicHost(url.hostname);
}

/** Follow redirects manually, re-validating every hop before connecting to it. */
export async function fetchFollowing(
  start: URL,
  opts: Omit<RequestOptions, "timeoutMs"> & { timeoutMs: () => number; maxRedirects?: number },
): Promise<FollowResult> {
  const maxRedirects = opts.maxRedirects ?? 5;
  const chain: RedirectHop[] = [];
  const t0 = performance.now();
  let current = start;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertFetchable(current);
    const res = await httpRequest(current, { ...opts, timeoutMs: opts.timeoutMs() });
    const location = res.headers.location;
    if (res.status >= 300 && res.status < 400 && location) {
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        throw new Error(`Invalid redirect location: ${location}`);
      }
      next.hash = "";
      chain.push({ url: current.toString(), status: res.status, location: next.toString() });
      current = next;
      continue;
    }
    return { final: res, chain, totalMs: Math.round(performance.now() - t0) };
  }
  throw Object.assign(new Error(`Too many redirects (more than ${maxRedirects}).`), { code: "ETOOMANYREDIRECTS" });
}

/** Tracks a wall-clock budget so the whole scan fits inside a serverless invocation. */
export class Budget {
  private readonly end: number;
  constructor(totalMs: number) {
    this.end = Date.now() + totalMs;
  }
  remaining(cap = Infinity): number {
    return Math.max(0, Math.min(cap, this.end - Date.now()));
  }
}

const CONNECTION_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "EPIPE"]);

export function isTlsError(err: unknown): boolean {
  const code = String((err as NodeJS.ErrnoException)?.code ?? "");
  return /^CERT_|^ERR_TLS_|^ERR_SSL_|SELF_SIGNED|UNABLE_TO_|DEPTH_ZERO|_CERT/.test(code);
}

export function isConnectionError(err: unknown): boolean {
  return CONNECTION_CODES.has(String((err as NodeJS.ErrnoException)?.code ?? "")) || isTlsError(err);
}

export function friendlyError(err: unknown): { message: string; status: number } {
  const e = err as NodeJS.ErrnoException;
  const code = String(e?.code ?? "");
  if (err instanceof BlockedTargetError || code === "EBLOCKED") return { message: e.message, status: 422 };
  if (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "ENODATA") return { message: "The domain couldn't be resolved. Check the spelling and DNS.", status: 422 };
  if (code === "ECONNREFUSED") return { message: "The server refused the connection.", status: 502 };
  if (code === "ETIMEDOUT") return { message: "The site took too long to respond.", status: 504 };
  if (code === "ETOOMANYREDIRECTS") return { message: e.message, status: 502 };
  if (isTlsError(err)) return { message: `The site's TLS certificate couldn't be verified (${code}).`, status: 502 };
  if (CONNECTION_CODES.has(code)) return { message: `Couldn't connect to the site (${code}).`, status: 502 };
  return { message: e?.message || "The scan failed.", status: 502 };
}
