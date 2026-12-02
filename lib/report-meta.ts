// Shared (client + server). Plain-English "why it matters" text per check, and grading.
import type { CheckResult, ScanReport } from "./types";

export type Grade = ScanReport["grade"];

export function gradeFor(score: number): Grade {
  return score >= 90 ? "A" : score >= 80 ? "B" : score >= 70 ? "C" : score >= 60 ? "D" : "F";
}

/** Why each check matters, written for non-specialists. Keyed by CheckResult.id. */
export const IMPACT: Record<string, string> = {
  // Functionality
  "http-status": "If the page doesn't return a normal 200 response, visitors and search engines may see an error instead of your content.",
  "https-redirect":
    "People often type a domain without https://. Without a redirect they land on an insecure version, or on an error, instead of your secure site.",
  ttfb: "A slow first response makes the whole page feel slow, raises bounce rates, and can hurt search rankings.",
  title: "The title appears in browser tabs, bookmarks and search results. A missing or cut-off title makes the page harder to find and recognise.",
  "meta-description": "Search engines often show this text under your link. Without it they pick a random snippet, which can lower click-through.",
  "link-sample": "Broken links and missing files frustrate visitors, can break page features, and signal poor upkeep to search engines.",
  // Security
  https: "Without HTTPS, anyone on the same network (public Wi-Fi, an ISP) can read or change what visitors see and send, including passwords.",
  hsts: "HSTS tells browsers to always use HTTPS for your site, closing the brief window where an attacker could downgrade a visit to insecure HTTP.",
  csp: "A Content-Security-Policy limits which scripts can run, so a single injected script (XSS) can't easily steal data or hijack sessions.",
  "x-frame-options": "If other sites can load your page in a hidden frame, they can trick users into clicking buttons they can't see (clickjacking).",
  "x-content-type-options": "Without nosniff, browsers may guess a file's type and run an uploaded file as a script, opening the door to attacks.",
  "referrer-policy": "Full URLs can contain private details (search terms, IDs, tokens). This header controls how much of them leaks to other sites.",
  "permissions-policy": "Turning off browser features you don't use (camera, microphone, location) limits what injected or third-party code can do.",
  cors: "Overly open CORS rules let any website read responses from your site in a visitor's browser, which can expose private data.",
  "mixed-content": "Insecure http:// files on a secure page can be tampered with in transit, and browsers may block them, breaking the page.",
  cookies: "Missing cookie flags make it easier to steal login sessions over insecure connections, through injected scripts, or via cross-site requests.",
  "server-disclosure": "Advertising exact software versions helps attackers quickly match your site to known vulnerabilities.",
  spf: "SPF lists which servers may send email for your domain. Without it, scammers can more easily send phishing emails that look like they're from you.",
  dmarc: "DMARC tells mail providers what to do with email that fails SPF/DKIM checks. Without an enforcing policy, spoofed emails still reach inboxes.",
};

const GENERIC_IMPACT = "This affects how reliably and safely your site serves visitors.";

export function impactFor(check: Pick<CheckResult, "id" | "impact">): string {
  return check.impact || IMPACT[check.id] || GENERIC_IMPACT;
}
