// Shared runtime validation for scan JSON coming from the API, localStorage, or an imported file.
// Returns a normalized ScanReport, or null if the data is unusable.
import { gradeFor } from "./report-meta";
import { REPORT_VERSION, type CheckResult, type ScanReport } from "./types";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);
const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const clampScore = (v: unknown) => Math.max(0, Math.min(100, Math.round(num(v))));

function parseCheck(v: unknown): CheckResult | null {
  if (!isObj(v)) return null;
  const status = v.status;
  const group = v.group;
  if (status !== "pass" && status !== "warn" && status !== "fail") return null;
  if (group !== "functionality" && group !== "security") return null;
  if (typeof v.id !== "string" || typeof v.title !== "string") return null;
  return {
    id: v.id,
    group,
    category: str(v.category, "General") as CheckResult["category"],
    title: v.title,
    status,
    detail: str(v.detail),
    impact: typeof v.impact === "string" ? v.impact : undefined,
    remediation: typeof v.remediation === "string" ? v.remediation : undefined,
    weight: num(v.weight),
  };
}

function groupScore(checks: CheckResult[], group: CheckResult["group"]): number {
  let earned = 0;
  let possible = 0;
  for (const c of checks) {
    if (c.group !== group || c.weight <= 0) continue;
    possible += c.weight;
    earned += c.status === "pass" ? c.weight : c.status === "warn" ? c.weight / 2 : 0;
  }
  return possible === 0 ? 100 : Math.round((earned / possible) * 100);
}

export function parseScanReport(data: unknown): ScanReport | null {
  if (!isObj(data) || data.version !== REPORT_VERSION) return null;
  if (typeof data.id !== "string" || typeof data.hostname !== "string" || !Array.isArray(data.checks)) return null;

  const checks = data.checks.map(parseCheck).filter((c): c is CheckResult => c !== null);
  if (checks.length === 0) return null;

  const s = isObj(data.summary) ? data.summary : {};
  const functionalityScore = typeof s.functionalityScore === "number" ? clampScore(s.functionalityScore) : groupScore(checks, "functionality");
  const securityScore = typeof s.securityScore === "number" ? clampScore(s.securityScore) : groupScore(checks, "security");
  const score = clampScore(data.score);
  const t = isObj(data.timing) ? data.timing : {};

  return {
    version: REPORT_VERSION,
    id: data.id,
    target: str(data.target, `https://${data.hostname}/`),
    finalUrl: str(data.finalUrl, str(data.target)),
    hostname: data.hostname,
    scannedAt: str(data.scannedAt, new Date(0).toISOString()),
    durationMs: num(data.durationMs),
    httpStatus: num(data.httpStatus),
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
    timing: { ttfbMs: num(t.ttfbMs), htmlLoadMs: num(t.htmlLoadMs), redirectMs: num(t.redirectMs) },
    redirects: Array.isArray(data.redirects) ? (data.redirects.filter(isObj) as unknown as ScanReport["redirects"]) : [],
    linkSamples: Array.isArray(data.linkSamples) ? (data.linkSamples.filter(isObj) as unknown as ScanReport["linkSamples"]) : [],
    checks,
    responseHeaders: isObj(data.responseHeaders)
      ? Object.fromEntries(Object.entries(data.responseHeaders).filter(([, v]) => typeof v === "string")) as Record<string, string>
      : {},
    notes: Array.isArray(data.notes) ? data.notes.filter((n): n is string => typeof n === "string") : [],
  };
}
