// Pure check builders: given what was observed, produce CheckResults.
// No network access here, which keeps them easy to unit-test.
import type { IncomingHttpHeaders } from "node:http";
import type { TxtLookup } from "./dns-checks";
import { extractMetaDescription, extractTitle, findMixedContent } from "./html";
import { gradeFor, IMPACT } from "./report-meta";
import type { CheckResult, LinkSample, RedirectHop } from "./types";

export type HttpProbe =
  | { ok: true; chain: RedirectHop[]; finalUrl: string; status: number }
  | { ok: false; error: string };

export interface Observations {
  target: URL;
  finalUrl: URL;
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
  ttfbMs: number;
  redirectMs: number;
  httpProbe: HttpProbe;
  linkSamples: LinkSample[];
  email: { spf: TxtLookup; dmarc: TxtLookup } | null;
}

const header = (h: IncomingHttpHeaders, name: string): string | undefined => {
  const v = h[name.toLowerCase()];
  return Array.isArray(v) ? v.join(", ") : v;
};

/* ============================ FUNCTIONALITY ============================ */

export function checkHttpStatus(o: Observations): CheckResult {
  const base = { id: "http-status", group: "functionality", category: "Availability", title: "HTTP status code", weight: 15 } as const;
  const s = o.status;
  if (s >= 200 && s < 300) return { ...base, status: "pass", detail: `The page responded with ${s}.` };
  if (s >= 500)
    return {
      ...base,
      status: "fail",
      detail: `The page responded with server error ${s}.`,
      remediation: "The server is erroring on this page. Check application logs and your hosting provider's status.",
    };
  if (s === 401 || s === 403)
    return {
      ...base,
      status: "warn",
      detail: `The page responded with ${s} (access restricted).`,
      remediation: "If this page should be public, check access rules, WAF/bot protection, or IP allowlists that may be blocking visitors.",
    };
  return {
    ...base,
    status: "fail",
    detail: `The page responded with ${s}.`,
    remediation: s === 404 ? "The URL wasn't found. Check the path or add a redirect from old URLs." : "Make sure the page returns a 200 OK for normal visitors.",
  };
}

export function checkHttpsRedirect(o: Observations): CheckResult {
  const base = { id: "https-redirect", group: "functionality", category: "Transport", title: "HTTP → HTTPS redirect", weight: 8 } as const;
  const p = o.httpProbe;
  if (!p.ok) {
    return {
      ...base,
      status: "warn",
      detail: `http://${o.target.hostname}/ couldn't be reached (${p.error}).`,
      remediation: "Visitors who type the domain without https:// may hit an error. Listen on port 80 and redirect everything to HTTPS.",
    };
  }
  if (!p.finalUrl.startsWith("https://")) {
    return {
      ...base,
      status: "fail",
      detail: `http://${o.target.hostname}/ is served over plain HTTP (status ${p.status}) without redirecting.`,
      remediation: "Add a permanent (301 or 308) redirect from every http:// URL to its https:// equivalent.",
    };
  }
  const first = p.chain[0];
  const permanent = first && (first.status === 301 || first.status === 308);
  const hops = p.chain.length;
  if (!permanent) {
    return {
      ...base,
      status: "warn",
      detail: `HTTP redirects to HTTPS, but with a temporary ${first?.status ?? "?"} redirect.`,
      remediation: "Use a permanent 301 or 308 redirect so browsers and search engines remember the HTTPS version.",
    };
  }
  if (hops > 2) {
    return {
      ...base,
      status: "warn",
      detail: `HTTP reaches HTTPS after ${hops} redirects.`,
      remediation: "Redirect straight to the final https:// URL in one hop to save round-trips.",
    };
  }
  return { ...base, status: "pass", detail: `HTTP redirects to HTTPS with a ${first.status} (${hops} hop${hops === 1 ? "" : "s"}).` };
}

export function checkTtfb(o: Observations): CheckResult {
  const base = { id: "ttfb", group: "functionality", category: "Performance", title: "Response time (TTFB)", weight: 8 } as const;
  const extra = o.redirectMs > 0 ? ` Redirects added ${o.redirectMs} ms before that.` : "";
  const detail = `Time to first byte was ${o.ttfbMs} ms (includes DNS, TCP and TLS setup).${extra}`;
  if (o.ttfbMs <= 800) return { ...base, status: "pass", detail };
  if (o.ttfbMs <= 1800)
    return {
      ...base,
      status: "warn",
      detail,
      remediation: "The server is slow to start responding. Consider caching, a CDN, or profiling slow server-side work.",
    };
  return {
    ...base,
    status: "fail",
    detail,
    remediation: "The server takes a long time to respond. Add page/edge caching, a CDN, and look for slow database or API calls.",
  };
}

export function checkTitle(o: Observations, isHtml: boolean): CheckResult {
  const base = { id: "title", group: "functionality", category: "Content", title: "Page title", weight: 5 } as const;
  if (!isHtml) return { ...base, status: "warn", detail: "The page didn't return HTML, so no title was found.", remediation: "Serve an HTML page at this URL." };
  const title = extractTitle(o.body);
  if (!title)
    return {
      ...base,
      status: "fail",
      detail: "No <title> tag was found.",
      remediation: "Add a unique, descriptive <title> (about 30–60 characters). It shows in browser tabs and search results.",
    };
  if (title.length > 70)
    return {
      ...base,
      status: "warn",
      detail: `Title is ${title.length} characters: “${title.slice(0, 80)}…”`,
      remediation: "Shorten the title to about 60 characters so it isn't cut off in search results.",
    };
  return { ...base, status: "pass", detail: `“${title}”` };
}

export function checkMetaDescription(o: Observations, isHtml: boolean): CheckResult {
  const base = { id: "meta-description", group: "functionality", category: "Content", title: "Meta description", weight: 3 } as const;
  if (!isHtml) return { ...base, status: "warn", detail: "The page didn't return HTML.", remediation: "Serve an HTML page at this URL." };
  const desc = extractMetaDescription(o.body);
  if (desc === null || desc === "")
    return {
      ...base,
      status: "warn",
      detail: "No meta description was found.",
      remediation: 'Add <meta name="description" content="…"> with a 1–2 sentence summary (about 120–160 characters).',
    };
  if (desc.length > 170)
    return {
      ...base,
      status: "warn",
      detail: `Description is ${desc.length} characters.`,
      remediation: "Trim the description to about 160 characters so search engines don't truncate it.",
    };
  return { ...base, status: "pass", detail: `“${desc}”` };
}

export function checkLinkSample(o: Observations, isHtml: boolean): CheckResult {
  const base = { id: "link-sample", group: "functionality", category: "Links", title: "Sampled links & assets", weight: 8 } as const;
  const samples = o.linkSamples.filter((s) => !s.skipped);
  const skippedNote = o.linkSamples.length > samples.length ? ` ${o.linkSamples.length - samples.length} redirected to a blocked address and were skipped.` : "";
  if (!isHtml || samples.length === 0) {
    return { ...base, weight: 0, status: "pass", detail: "No same-site links or assets were found in the initial HTML to sample." };
  }
  const broken = samples.filter((s) => !s.ok);
  if (broken.length === 0) return { ...base, status: "pass", detail: `All ${samples.length} sampled same-site links/assets responded successfully.${skippedNote}` };
  const list = broken
    .slice(0, 4)
    .map((b) => `${new URL(b.url).pathname || "/"} (${b.status ?? b.error ?? "error"})`)
    .join(", ");
  const severe = broken.length >= 2 || broken.length / samples.length > 0.25;
  return {
    ...base,
    status: severe ? "fail" : "warn",
    detail: `${broken.length} of ${samples.length} sampled URLs failed: ${list}.${skippedNote}`,
    remediation: "Fix or remove broken links and missing files, or add redirects for moved pages. Run a full link checker for complete coverage.",
  };
}

/* ============================== SECURITY =============================== */

export function checkHttps(o: Observations): CheckResult {
  const base = { id: "https", group: "security", category: "Transport", title: "HTTPS in use", weight: 15 } as const;
  if (o.finalUrl.protocol === "https:") return { ...base, status: "pass", detail: "The page is served over HTTPS with a certificate that validated." };
  return {
    ...base,
    status: "fail",
    detail: "The page is served over plain HTTP, so traffic can be read or modified in transit.",
    remediation: "Enable HTTPS. Free certificates are available from Let's Encrypt, and most hosts/CDNs can turn it on automatically.",
  };
}

export function checkHsts(o: Observations): CheckResult {
  const base = { id: "hsts", group: "security", category: "Headers", title: "Strict-Transport-Security", weight: 8 } as const;
  if (o.finalUrl.protocol !== "https:") {
    return { ...base, status: "fail", detail: "HSTS can't be used without HTTPS.", remediation: "Enable HTTPS first, then add an HSTS header." };
  }
  const v = header(o.headers, "strict-transport-security");
  if (!v)
    return {
      ...base,
      status: "fail",
      detail: "No Strict-Transport-Security header was sent.",
      remediation: "Add `Strict-Transport-Security: max-age=31536000; includeSubDomains` so browsers always use HTTPS for your site.",
    };
  const maxAge = Number(v.match(/max-age\s*=\s*"?(\d+)/i)?.[1] ?? 0);
  if (maxAge < 15552000)
    return {
      ...base,
      status: "warn",
      detail: `HSTS is set, but max-age is only ${maxAge} seconds.`,
      remediation: "Raise max-age to at least 31536000 (one year) once you're confident HTTPS works everywhere.",
    };
  return { ...base, status: "pass", detail: v };
}

export function checkCsp(o: Observations): CheckResult {
  const base = { id: "csp", group: "security", category: "Headers", title: "Content-Security-Policy", weight: 10 } as const;
  const v = header(o.headers, "content-security-policy");
  if (!v) {
    const ro = header(o.headers, "content-security-policy-report-only");
    return {
      ...base,
      status: ro ? "warn" : "fail",
      detail: ro ? "A report-only CSP is set, so it's monitored but not enforced." : "No Content-Security-Policy header was sent.",
      remediation: ro
        ? "Review the violation reports, then switch to an enforced Content-Security-Policy header."
        : "Add a Content-Security-Policy that limits where scripts can load from. Start with report-only mode to avoid breaking the site.",
    };
  }
  const scriptDirective = v.match(/script-src[^;]*/i)?.[0] ?? v.match(/default-src[^;]*/i)?.[0] ?? "";
  const unsafe = /'unsafe-inline'|'unsafe-eval'/i.test(scriptDirective) && !/'nonce-|'sha(256|384|512)-|'strict-dynamic'/i.test(scriptDirective);
  if (!scriptDirective)
    return {
      ...base,
      status: "warn",
      detail: "CSP is present but doesn't restrict scripts (no script-src or default-src).",
      remediation: "Add a script-src (or default-src) directive so the policy actually limits script sources.",
    };
  if (unsafe)
    return {
      ...base,
      status: "warn",
      detail: "CSP allows 'unsafe-inline' or 'unsafe-eval' for scripts, which weakens XSS protection.",
      remediation: "Replace 'unsafe-inline'/'unsafe-eval' with nonces or hashes for the scripts you need.",
    };
  return { ...base, status: "pass", detail: v.length > 200 ? `${v.slice(0, 200)}…` : v };
}

export function checkFraming(o: Observations): CheckResult {
  const base = { id: "x-frame-options", group: "security", category: "Headers", title: "X-Frame-Options / frame-ancestors", weight: 6 } as const;
  const csp = header(o.headers, "content-security-policy") ?? "";
  const xfo = header(o.headers, "x-frame-options");
  if (/frame-ancestors/i.test(csp)) return { ...base, status: "pass", detail: `CSP sets ${csp.match(/frame-ancestors[^;]*/i)?.[0]}.` };
  if (xfo && /^\s*(deny|sameorigin)\s*$/i.test(xfo)) return { ...base, status: "pass", detail: `X-Frame-Options: ${xfo}` };
  return {
    ...base,
    status: "fail",
    detail: xfo ? `X-Frame-Options has an unrecognized value: ${xfo}` : "Nothing stops other sites from embedding this page in a frame.",
    remediation: "Add `X-Frame-Options: DENY` (or SAMEORIGIN), or a CSP `frame-ancestors 'self'` directive, to prevent clickjacking.",
  };
}

export function checkContentTypeOptions(o: Observations): CheckResult {
  const base = { id: "x-content-type-options", group: "security", category: "Headers", title: "X-Content-Type-Options", weight: 5 } as const;
  const v = header(o.headers, "x-content-type-options");
  if (v && /nosniff/i.test(v)) return { ...base, status: "pass", detail: v };
  return {
    ...base,
    status: "fail",
    detail: v ? `Unexpected value: ${v}` : "No X-Content-Type-Options header was sent.",
    remediation: "Add `X-Content-Type-Options: nosniff` so browsers don't guess (and misinterpret) file types.",
  };
}

export function checkReferrerPolicy(o: Observations): CheckResult {
  const base = { id: "referrer-policy", group: "security", category: "Headers", title: "Referrer-Policy", weight: 3 } as const;
  const v = header(o.headers, "referrer-policy");
  if (!v)
    return {
      ...base,
      status: "warn",
      detail: "No Referrer-Policy header was sent (browsers fall back to their default).",
      remediation: "Add `Referrer-Policy: strict-origin-when-cross-origin` to avoid leaking full URLs to other sites.",
    };
  if (/unsafe-url|no-referrer-when-downgrade/i.test(v))
    return {
      ...base,
      status: "warn",
      detail: `Referrer-Policy is permissive: ${v}`,
      remediation: "Use `strict-origin-when-cross-origin` or stricter so full URLs aren't sent to other sites.",
    };
  return { ...base, status: "pass", detail: v };
}

export function checkPermissionsPolicy(o: Observations): CheckResult {
  const base = { id: "permissions-policy", group: "security", category: "Headers", title: "Permissions-Policy", weight: 3 } as const;
  const v = header(o.headers, "permissions-policy");
  if (v) return { ...base, status: "pass", detail: v.length > 160 ? `${v.slice(0, 160)}…` : v };
  return {
    ...base,
    status: "warn",
    detail: "No Permissions-Policy header was sent.",
    remediation: "Add a Permissions-Policy that turns off browser features you don't use, e.g. `camera=(), microphone=(), geolocation=()`.",
  };
}

export function checkCors(o: Observations): CheckResult {
  const base = { id: "cors", group: "security", category: "Headers", title: "CORS on the page", weight: 2 } as const;
  const origin = header(o.headers, "access-control-allow-origin");
  const creds = header(o.headers, "access-control-allow-credentials");
  if (origin === "*" && /true/i.test(creds ?? ""))
    return {
      ...base,
      status: "fail",
      detail: "Access-Control-Allow-Origin is * together with Allow-Credentials: true.",
      remediation: "Never combine a wildcard origin with credentials. Allow only specific trusted origins.",
    };
  if (origin === "*")
    return {
      ...base,
      status: "warn",
      detail: "Access-Control-Allow-Origin: * lets any website read this response.",
      remediation: "Fine for public content; otherwise limit CORS to specific trusted origins.",
    };
  return { ...base, status: "pass", detail: origin ? `Access-Control-Allow-Origin: ${origin}` : "No cross-origin access is granted on this page." };
}

export function checkMixedContent(o: Observations, isHtml: boolean): CheckResult {
  const base = { id: "mixed-content", group: "security", category: "Transport", title: "Mixed content", weight: 4 } as const;
  if (o.finalUrl.protocol !== "https:" || !isHtml) {
    return { ...base, weight: 0, status: "pass", detail: "Not applicable (page isn't HTML served over HTTPS)." };
  }
  const found = findMixedContent(o.body);
  if (found.length === 0) return { ...base, status: "pass", detail: "No http:// scripts, styles, frames or media in the initial HTML." };
  return {
    ...base,
    status: found.length > 2 ? "fail" : "warn",
    detail: `${found.length} insecure http:// resource(s), e.g. ${found[0]}`,
    remediation: "Load every script, stylesheet, image and frame over https://. Browsers block or warn about mixed content.",
  };
}

export function checkCookies(o: Observations): CheckResult {
  const base = { id: "cookies", group: "security", category: "Cookies", title: "Cookie flags", weight: 6 } as const;
  const raw = o.headers["set-cookie"] ?? [];
  if (raw.length === 0) return { ...base, weight: 0, status: "pass", detail: "No cookies were set on this response, so there's nothing to flag." };

  const https = o.finalUrl.protocol === "https:";
  const issues: string[] = [];
  let severe = false;
  for (const cookie of raw) {
    const [pair, ...attrs] = cookie.split(";");
    const name = pair.split("=")[0]?.trim() || "(unnamed)";
    const a = attrs.map((x) => x.trim().toLowerCase());
    const missing: string[] = [];
    if (!a.includes("secure")) missing.push("Secure");
    if (!a.includes("httponly")) missing.push("HttpOnly");
    const sameSite = a.find((x) => x.startsWith("samesite="));
    if (!sameSite) missing.push("SameSite");
    if (sameSite === "samesite=none" && !a.includes("secure")) severe = true;
    if (https && !a.includes("secure") && /sess|auth|token|sid|login/i.test(name)) severe = true;
    if (missing.length) issues.push(`${name}: missing ${missing.join(", ")}`);
  }
  if (issues.length === 0) return { ...base, status: "pass", detail: `${raw.length} cookie(s) set, all with Secure, HttpOnly and SameSite.` };
  return {
    ...base,
    status: severe ? "fail" : "warn",
    detail: issues.join("; "),
    remediation:
      "Mark cookies Secure (HTTPS only), HttpOnly (hidden from JavaScript, unless scripts truly need them), and SameSite=Lax or Strict to reduce theft and CSRF risk.",
  };
}

const FRAMEWORK_HEADERS = ["x-powered-by", "x-aspnet-version", "x-aspnetmvc-version", "x-generator", "x-drupal-cache", "x-runtime", "x-version"];

export function checkDisclosure(o: Observations): CheckResult {
  const base = { id: "server-disclosure", group: "security", category: "Disclosure", title: "Server / framework headers", weight: 4 } as const;
  const exposed: string[] = [];
  const server = header(o.headers, "server");
  if (server && /\d/.test(server)) exposed.push(`Server: ${server}`);
  for (const name of FRAMEWORK_HEADERS) {
    const v = header(o.headers, name);
    if (v) exposed.push(`${name}: ${v}`);
  }
  if (exposed.length === 0) {
    return { ...base, status: "pass", detail: server ? `Server header is generic (${server}); no framework versions exposed.` : "No server software or framework versions exposed." };
  }
  return {
    ...base,
    status: "warn",
    detail: `Exposed: ${exposed.join("; ")}`,
    remediation: "Remove version numbers and framework headers (e.g. X-Powered-By) so attackers can't easily match your stack to known vulnerabilities.",
  };
}

export function checkSpf(o: Observations): CheckResult {
  const base = { id: "spf", group: "security", category: "Email DNS", title: "SPF record", weight: 3 } as const;
  if (!o.email || o.email.spf.records === null)
    return { ...base, weight: 0, status: "warn", detail: "SPF couldn't be checked (DNS lookup failed or timed out).", remediation: "Re-run the scan, or check TXT records with your DNS provider." };
  const { name, records } = o.email.spf;
  if (records.length === 0)
    return {
      ...base,
      status: "warn",
      detail: `No SPF record found on ${name}.`,
      remediation: "Publish a TXT record like `v=spf1 include:<your-mail-provider> -all`. If the domain never sends email, use `v=spf1 -all`.",
    };
  if (records.length > 1)
    return {
      ...base,
      status: "fail",
      detail: `${records.length} SPF records found on ${name}; receivers treat this as an error.`,
      remediation: "Merge them into a single `v=spf1 …` TXT record.",
    };
  const r = records[0];
  if (/[+]all\b/i.test(r) || /\sall\b/i.test(r.replace(/[~?+-]all/gi, "")))
    return { ...base, status: "fail", detail: r, remediation: "`+all` lets anyone send as your domain. Change it to `~all` or `-all`." };
  if (/\?all\b/i.test(r)) return { ...base, status: "warn", detail: r, remediation: "`?all` is neutral and offers no protection. Use `~all` or, ideally, `-all`." };
  if (!/[~-]all\b/i.test(r) && !/redirect=/i.test(r))
    return { ...base, status: "warn", detail: r, remediation: "End the SPF record with `~all` or `-all` so unlisted senders are rejected." };
  return { ...base, status: "pass", detail: r };
}

export function checkDmarc(o: Observations): CheckResult {
  const base = { id: "dmarc", group: "security", category: "Email DNS", title: "DMARC record", weight: 3 } as const;
  if (!o.email || o.email.dmarc.records === null)
    return { ...base, weight: 0, status: "warn", detail: "DMARC couldn't be checked (DNS lookup failed or timed out).", remediation: "Re-run the scan, or check TXT records with your DNS provider." };
  const { name, records } = o.email.dmarc;
  if (records.length === 0)
    return {
      ...base,
      status: "warn",
      detail: `No DMARC record found at ${name}.`,
      remediation: "Publish a TXT record at _dmarc.<domain>, starting with `v=DMARC1; p=none; rua=mailto:you@yourdomain` and tightening to quarantine/reject.",
    };
  if (records.length > 1) return { ...base, status: "fail", detail: `Multiple DMARC records at ${name}.`, remediation: "Keep exactly one DMARC TXT record." };
  const r = records[0];
  const policy = r.match(/\bp\s*=\s*(\w+)/i)?.[1]?.toLowerCase();
  if (policy === "reject" || policy === "quarantine") return { ...base, status: "pass", detail: `${name}: ${r}` };
  return {
    ...base,
    status: "warn",
    detail: `${name}: ${r}`,
    remediation: policy === "none" ? "p=none only monitors. Once reports look clean, move to p=quarantine and then p=reject." : "Set a valid policy: p=quarantine or p=reject.",
  };
}

/* =============================== SCORING =============================== */

function weighted(checks: CheckResult[]): number {
  let earned = 0;
  let possible = 0;
  for (const c of checks) {
    if (c.weight <= 0) continue;
    possible += c.weight;
    earned += c.status === "pass" ? c.weight : c.status === "warn" ? c.weight * 0.5 : 0;
  }
  return possible === 0 ? 100 : Math.round((earned / possible) * 100);
}

export { gradeFor };

export function scoreChecks(checks: CheckResult[]) {
  const score = weighted(checks);
  const functionalityScore = weighted(checks.filter((c) => c.group === "functionality"));
  const securityScore = weighted(checks.filter((c) => c.group === "security"));
  return {
    score,
    grade: gradeFor(score),
    summary: {
      pass: checks.filter((c) => c.status === "pass").length,
      warn: checks.filter((c) => c.status === "warn").length,
      fail: checks.filter((c) => c.status === "fail").length,
      functionalityScore,
      functionalityGrade: gradeFor(functionalityScore),
      securityScore,
      securityGrade: gradeFor(securityScore),
    },
  };
}

export function buildChecks(o: Observations): CheckResult[] {
  const ct = header(o.headers, "content-type") ?? "";
  const isHtml = /html/i.test(ct) && o.body.length > 0;
  const checks: CheckResult[] = [
    // Functionality
    checkHttpStatus(o),
    checkHttpsRedirect(o),
    checkTtfb(o),
    checkTitle(o, isHtml),
    checkMetaDescription(o, isHtml),
    checkLinkSample(o, isHtml),
    // Security
    checkHttps(o),
    checkHsts(o),
    checkCsp(o),
    checkFraming(o),
    checkContentTypeOptions(o),
    checkReferrerPolicy(o),
    checkPermissionsPolicy(o),
    checkCors(o),
    checkMixedContent(o, isHtml),
    checkCookies(o),
    checkDisclosure(o),
    checkSpf(o),
    checkDmarc(o),
  ];
  return checks.map((c) => ({ ...c, impact: IMPACT[c.id] }));
}
