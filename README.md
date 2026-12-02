# Site Check Demo

A lightweight Next.js (App Router) + TypeScript + Tailwind CSS demo for running **passive** website security checks.

> **Demo only.** Scans make a few ordinary requests to the domain you submit and review publicly visible signals.
> Only test sites you own or have explicit permission to check.

No database, authentication, payments, or webhooks. Scan history lives in the browser's `localStorage`.

## Getting started

```bash
npm install
cp .env.example .env.local   # optional
npm run dev
```

Open http://localhost:3000.

## Configuration

| Variable              | Required | Purpose                                                        |
| --------------------- | -------- | -------------------------------------------------------------- |
| `NEXT_PUBLIC_APP_URL` | No       | Base URL used for page metadata. Defaults to `http://localhost:3000`. |

## API: `POST /api/scan`

```bash
curl -X POST http://localhost:3000/api/scan \
  -H 'content-type: application/json' \
  -d '{"target":"example.com","confirmed":true}'
```

`confirmed: true` is required (the user's statement that they own or may test the site).

**Response (200)** — abridged:

```jsonc
{
  "version": 2,
  "id": "…", "target": "https://example.com/", "finalUrl": "https://www.example.com/",
  "hostname": "example.com", "scannedAt": "…", "durationMs": 1840, "httpStatus": 200,
  "score": 78, "grade": "C",
  "summary": { "pass": 12, "warn": 5, "fail": 2, "functionalityScore": 91, "securityScore": 71 },
  "timing": { "ttfbMs": 212, "htmlLoadMs": 260, "redirectMs": 95 },
  "checks": [
    {
      "id": "csp", "group": "security", "category": "Headers", "title": "Content-Security-Policy",
      "status": "fail", "weight": 10,
      "detail": "No Content-Security-Policy header was sent.",
      "remediation": "Add a Content-Security-Policy that limits where scripts can load from. …"
    }
  ],
  "linkSamples": [{ "url": "https://www.example.com/about", "kind": "link", "status": 200, "ok": true, "ms": 120 }],
  "redirects": [{ "url": "https://example.com/", "status": 301, "location": "https://www.example.com/" }],
  "responseHeaders": { "…": "…" },
  "notes": []
}
```

**Errors** return `{ "error": "plain-English message" }` with 400 (bad input), 415 (not JSON), 422 (blocked target / unresolvable domain), 429 (rate limited), 502/504 (site unreachable / timed out).

### Checks

| Group | Check | Weight |
| --- | --- | --- |
| Functionality | HTTP status code | 15 |
| Functionality | HTTP → HTTPS redirect (permanent, few hops) | 8 |
| Functionality | Time to first byte (≤800 ms pass, ≤1800 ms warn) | 8 |
| Functionality | `<title>` present and not too long | 5 |
| Functionality | Meta description present | 3 |
| Functionality | Up to 4 links + 4 assets (same-site only) reachable | 8 |
| Security | HTTPS in use | 15 |
| Security | Strict-Transport-Security (max-age ≥ 180 days) | 8 |
| Security | Content-Security-Policy (no unsafe-inline/eval without nonces) | 10 |
| Security | X-Frame-Options or CSP frame-ancestors | 6 |
| Security | X-Content-Type-Options: nosniff | 5 |
| Security | Referrer-Policy | 3 |
| Security | Permissions-Policy | 3 |
| Security | CORS (wildcard / wildcard + credentials) | 2 |
| Security | Mixed content in initial HTML | 4 |
| Security | Set-Cookie flags: Secure, HttpOnly, SameSite (only scored if cookies are set) | 6 |
| Security | Server / framework version headers | 4 |
| Security | SPF TXT record | 3 |
| Security | DMARC TXT record (with parent-domain fallback) | 3 |

Score = weighted average (pass = full weight, warn = half, fail = 0); checks with weight 0
(not applicable, or DNS unavailable) are shown but not scored. Grades: A ≥ 90, B ≥ 80, C ≥ 70, D ≥ 60, F below.

If the user types a bare domain and HTTPS can't connect, the scan falls back to `http://` and says so in `notes`.

### Requests a scan makes

1 GET of the page (+ redirects, max 5; body capped at 512 KB), 1 GET of `http://host/` (headers only),
up to 8 HEAD probes of same-site URLs (GET retry on error, body not read), and 2–3 DNS TXT lookups.
The whole scan is budgeted to ~9 s (6 s for the page, 3.5 s per probe, 2.5 s for DNS), and the route sets `maxDuration = 15`.
No payloads, fuzzing, port scanning, or crawling. Third-party links/assets are never probed.

## SSRF protection

- **Input:** http/https only, ports 80/443 only, no embedded credentials; `localhost`, `.local`, `.internal`, `.lan`, `.home.arpa`, etc. rejected.
- **Address ranges blocked (IPv4):** 0/8, 10/8, 100.64/10, 127/8, 169.254/16 (cloud metadata), 172.16/12, 192.0.0/24, 192.0.2/24, 192.88.99/24, 192.168/16, 198.18/15, 198.51.100/24, 203.0.113/24, 224/4, 240/4.
- **IPv6:** only global unicast `2000::/3` is allowed, minus Teredo, documentation and ORCHID ranges. IPv4-mapped (`::ffff:a.b.c.d`), IPv4-compatible, NAT64 (`64:ff9b::/96`) and 6to4 (`2002::/16`) addresses are judged by the IPv4 address embedded inside them.
- **Every hop re-validated:** redirects are followed manually; each new URL goes through the same scheme/port/host checks before any connection is made.
- **Connect-time pinning:** all requests use a custom DNS `lookup` on the socket, so the IP actually connected to is checked. This also blocks DNS-rebinding (a name that resolves publicly during validation, then privately at connect time).

Remaining demo limitations: the rate limiter is in-memory and per-instance; the organizational domain for DMARC
is approximated without a public-suffix list.

## Report view (`/scan/[id]`)

- Header: scanned domain, timestamp, final URL, HTTP status, TTFB, and scan duration, plus Re-scan and JSON download.
- Two score cards, **Functionality** and **Security**, each with its own 0–100 score, A–F grade, and fail/warn/pass counts.
- Each group lists **Failed**, then **Warnings** (full cards: *What we found*, *Why it matters*, *How to fix*), then **Passed** (collapsed).
- Responsive: one column on mobile, with issue cards in two columns from `lg`.
- Error handling (`lib/scan-client.ts`): client timeout (25 s), offline detection, cancel, non-JSON gateway errors,
  429 with a `Retry-After` countdown, blocked/invalid input shown inline, malformed responses, and an error boundary for damaged saved reports.
- Reports are validated at runtime (`lib/validate.ts`) whether they come from the API, localStorage, or **Import JSON** on the dashboard.

## Project structure

```
app/
  layout.tsx            Shell, header, metadata
  page.tsx              Dashboard: scan form, recent scans, check list
  scan/[id]/page.tsx    Report view (reads from localStorage)
  api/scan/route.ts     POST /api/scan: validation, rate limit, error mapping
components/             ScanForm, RecentScans, ReportView, DemoNotice, ui helpers
lib/
  scanner.ts            Scan orchestration + time budget (server)
  checks.ts             Pure check builders, remediation text, scoring
  http.ts               Bounded HTTP client with redirect validation (server)
  network-guard.ts      SSRF guard: IP ranges, hostnames, connect-time lookup (server)
  dns-checks.ts         SPF / DMARC TXT lookups (server)
  html.ts               Title, meta description, link sampling, mixed content
  report-meta.ts        "Why it matters" text per check + grading (shared)
  validate.ts           Runtime validation/normalization of report JSON (shared)
  scan-client.ts        Browser call to /api/scan with friendly error mapping
  storage.ts            localStorage helpers (client)
  url.ts                Input normalization (shared)
  types.ts              Shared types
```
