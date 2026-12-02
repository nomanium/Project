export const REPORT_VERSION = 2;

export type CheckStatus = "pass" | "warn" | "fail";

export type CheckGroup = "functionality" | "security";

export type CheckCategory =
  | "Availability"
  | "Performance"
  | "Content"
  | "Links"
  | "Transport"
  | "Headers"
  | "Cookies"
  | "Disclosure"
  | "Email DNS";

export interface CheckResult {
  id: string;
  group: CheckGroup;
  category: CheckCategory;
  title: string;
  status: CheckStatus;
  /** What was observed, in plain English. */
  detail: string;
  /** Why this check matters, in plain English. */
  impact?: string;
  /** How to fix it, in plain English. Present for warn/fail. */
  remediation?: string;
  /** Contribution to the score. 0 = shown but not scored (e.g. no cookies set). */
  weight: number;
}

export interface LinkSample {
  url: string;
  kind: "link" | "asset";
  status: number | null;
  ok: boolean;
  ms: number;
  error?: string;
  /** True when the probe was refused by the SSRF guard (e.g. redirect to a private address). Not counted as broken. */
  skipped?: boolean;
}

export interface RedirectHop {
  url: string;
  status: number;
  location: string;
}

export interface ScanReport {
  version: typeof REPORT_VERSION;
  id: string;
  target: string;
  finalUrl: string;
  hostname: string;
  scannedAt: string;
  durationMs: number;
  httpStatus: number;
  score: number;
  grade: "A" | "B" | "C" | "D" | "F";
  summary: {
    pass: number;
    warn: number;
    fail: number;
    functionalityScore: number;
    functionalityGrade: "A" | "B" | "C" | "D" | "F";
    securityScore: number;
    securityGrade: "A" | "B" | "C" | "D" | "F";
  };
  timing: {
    ttfbMs: number;
    htmlLoadMs: number;
    redirectMs: number;
  };
  redirects: RedirectHop[];
  linkSamples: LinkSample[];
  checks: CheckResult[];
  responseHeaders: Record<string, string>;
  notes: string[];
}

export interface ScanErrorBody {
  error: string;
}
