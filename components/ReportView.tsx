"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { requestScan, type ScanFailure } from "@/lib/scan-client";
import { saveScan } from "@/lib/storage";
import type { CheckGroup, CheckResult, CheckStatus, ScanReport } from "@/lib/types";
import { IssueCard, PassRow } from "./CheckItem";
import DemoNotice from "./DemoNotice";
import ErrorAlert from "./ErrorAlert";
import { formatDate, GradeBadge, gradeStyles, Spinner, statusStyles } from "./ui";

const GROUPS: Array<{ id: CheckGroup; label: string; blurb: string }> = [
  { id: "functionality", label: "Functionality", blurb: "Availability, speed, page basics and links" },
  { id: "security", label: "Security", blurb: "HTTPS, headers, cookies, disclosure and email DNS" },
];
const STATUS_ORDER: CheckStatus[] = ["fail", "warn", "pass"];

type Counts = Record<CheckStatus, number>;
const countBy = (checks: CheckResult[]): Counts => ({
  fail: checks.filter((c) => c.status === "fail").length,
  warn: checks.filter((c) => c.status === "warn").length,
  pass: checks.filter((c) => c.status === "pass").length,
});

/* ----------------------------- header pieces ---------------------------- */

function ScoreCard({ label, blurb, score, grade, counts, href }: { label: string; blurb: string; score: number; grade: ScanReport["grade"]; counts: Counts; href: string }) {
  return (
    <a href={href} className="group block min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-slate-300 hover:shadow sm:p-5">
      <div className="flex items-center gap-4">
        <GradeBadge grade={grade} size="md" label={label} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-semibold text-slate-900">{label}</h2>
            <p className="text-sm text-slate-500">
              <span className={`text-2xl font-bold ${gradeStyles[grade].text}`}>{score}</span>/100
            </p>
          </div>
          <p className="truncate text-xs text-slate-500">{blurb}</p>
        </div>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={score} aria-valuemin={0} aria-valuemax={100} aria-label={`${label} score`}>
        <div className={`h-full rounded-full ${gradeStyles[grade].bar}`} style={{ width: `${score}%` }} />
      </div>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <span className="font-medium text-rose-700">{counts.fail} fail</span>
        <span className="font-medium text-amber-700">{counts.warn} warn</span>
        <span className="font-medium text-emerald-700">{counts.pass} pass</span>
        <span className="ml-auto text-slate-400 group-hover:text-slate-600">View details ↓</span>
      </p>
    </a>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="truncate font-medium text-slate-800" title={value}>
        {value}
      </dd>
    </div>
  );
}

/* ----------------------------- group section ---------------------------- */

function GroupSection({ id, label, checks }: { id: string; label: string; checks: CheckResult[] }) {
  const byStatus = (s: CheckStatus) => checks.filter((c) => c.status === s);
  const issues = checks.filter((c) => c.status !== "pass").length;

  return (
    <section id={id} className="scroll-mt-6 space-y-4">
      <div className="flex items-baseline justify-between gap-3 border-b border-slate-200 pb-2">
        <h2 className="text-lg font-semibold">{label}</h2>
        <p className="text-sm text-slate-500">{issues === 0 ? "No issues found 🎉" : `${issues} issue${issues === 1 ? "" : "s"} to review`}</p>
      </div>

      {STATUS_ORDER.map((status) => {
        const items = byStatus(status);
        if (items.length === 0) return null;
        const style = statusStyles[status];
        const heading = (
          <span className={`flex items-center gap-2 text-sm font-semibold ${style.heading}`}>
            <span aria-hidden>{style.icon}</span>
            {status === "fail" ? "Failed" : status === "warn" ? "Warnings" : "Passed"} ({items.length})
          </span>
        );

        if (status === "pass") {
          return (
            <details key={status} className="group rounded-lg border border-slate-200 bg-white px-4 py-3 [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
                {heading}
                <span className="text-xs text-slate-400 group-open:hidden">Show</span>
                <span className="hidden text-xs text-slate-400 group-open:inline">Hide</span>
              </summary>
              <ul className="mt-2 divide-y divide-slate-100">
                {items.map((c) => (
                  <PassRow key={c.id} check={c} />
                ))}
              </ul>
            </details>
          );
        }

        return (
          <div key={status} className="space-y-2">
            {heading}
            <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {items.map((c) => (
                <IssueCard key={c.id} check={c} />
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

/* ------------------------------- main view ------------------------------ */

export default function ReportView({ report }: { report: ScanReport }) {
  const router = useRouter();
  const [rescanning, setRescanning] = useState(false);
  const [rescanError, setRescanError] = useState<ScanFailure | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const { summary, timing } = report;

  const groups = useMemo(
    () =>
      GROUPS.map((g) => {
        const checks = report.checks.filter((c) => c.group === g.id);
        return { ...g, checks, counts: countBy(checks) };
      }),
    [report.checks],
  );

  async function rescan() {
    setRescanError(null);
    setRescanning(true);
    abortRef.current = new AbortController();
    const outcome = await requestScan(report.target, { signal: abortRef.current.signal });
    setRescanning(false);
    if (outcome.ok) {
      saveScan(outcome.report);
      router.push(`/scan/${outcome.report.id}`);
    } else {
      setRescanError(outcome.error);
    }
  }

  function downloadJson() {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `scan-${report.hostname}-${report.scannedAt.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6 sm:space-y-8">
      <Link href="/" className="inline-block text-sm text-slate-500 hover:text-slate-900">
        ← Back to dashboard
      </Link>

      {/* Domain + timestamp + actions */}
      <header className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Scan report</p>
            <h1 className="mt-1 break-all font-mono text-xl font-semibold sm:text-2xl">{report.hostname}</h1>
            <p className="mt-1 text-sm text-slate-500">
              <time dateTime={report.scannedAt}>{formatDate(report.scannedAt)}</time>
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <span className="mr-1 flex items-center gap-2 text-sm text-slate-600">
              Overall <GradeBadge grade={report.grade} label="Overall" /> <span className="font-semibold">{report.score}</span>
            </span>
            {rescanning ? (
              <button type="button" onClick={() => abortRef.current?.abort()} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium">
                <Spinner /> Cancel
              </button>
            ) : (
              <button type="button" onClick={rescan} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800">
                Re-scan
              </button>
            )}
            <button type="button" onClick={downloadJson} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50">
              JSON
            </button>
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-sm sm:grid-cols-4">
          <Fact label="Final URL" value={report.finalUrl} />
          <Fact label="HTTP status" value={String(report.httpStatus)} />
          <Fact label="Time to first byte" value={`${timing.ttfbMs} ms`} />
          <Fact label="Scan duration" value={`${(report.durationMs / 1000).toFixed(1)} s`} />
        </dl>
      </header>

      {rescanError && <ErrorAlert error={rescanError} onRetry={rescan} onDismiss={() => setRescanError(null)} />}

      {/* Group scores */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <ScoreCard label="Functionality" blurb={GROUPS[0].blurb} score={summary.functionalityScore} grade={summary.functionalityGrade} counts={groups[0].counts} href="#functionality" />
        <ScoreCard label="Security" blurb={GROUPS[1].blurb} score={summary.securityScore} grade={summary.securityGrade} counts={groups[1].counts} href="#security" />
      </div>

      {report.notes.length > 0 && (
        <ul className="space-y-1 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          {report.notes.map((n) => (
            <li key={n}>ℹ︎ {n}</li>
          ))}
        </ul>
      )}

      {groups.map((g) => (g.checks.length > 0 ? <GroupSection key={g.id} id={g.id} label={g.label} checks={g.checks} /> : null))}

      {/* Supporting detail */}
      <div className="space-y-3">
        {report.linkSamples.length > 0 && (
          <details className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm sm:px-5">
            <summary className="cursor-pointer text-sm font-semibold">Sampled links &amp; assets ({report.linkSamples.length})</summary>
            <ul className="mt-3 space-y-2 text-xs">
              {report.linkSamples.map((s) => (
                <li key={s.url} className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <span className={`w-10 shrink-0 font-mono font-semibold ${s.ok ? "text-emerald-700" : s.skipped ? "text-slate-400" : "text-rose-700"}`}>
                    {s.status ?? (s.skipped ? "SKIP" : "ERR")}
                  </span>
                  <span className="w-10 shrink-0 text-slate-400">{s.kind}</span>
                  <span className="min-w-0 flex-1 basis-48 break-all font-mono text-slate-600">{s.url}</span>
                  {s.error && <span className="w-full pl-[6.5rem] text-slate-500">{s.error}</span>}
                </li>
              ))}
            </ul>
          </details>
        )}

        {report.redirects.length > 0 && (
          <details className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm sm:px-5">
            <summary className="cursor-pointer text-sm font-semibold">Redirect chain ({report.redirects.length})</summary>
            <ol className="mt-2 space-y-1 break-all font-mono text-xs text-slate-600">
              {report.redirects.map((r, i) => (
                <li key={`${r.url}-${i}`}>
                  {r.url} <span className="text-slate-400">→ {r.status} →</span> {r.location}
                </li>
              ))}
            </ol>
          </details>
        )}

        <details className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm sm:px-5">
          <summary className="cursor-pointer text-sm font-semibold">Raw response headers ({Object.keys(report.responseHeaders).length})</summary>
          <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 font-mono text-xs sm:grid-cols-[200px_1fr]">
            {Object.entries(report.responseHeaders).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="font-semibold text-slate-700">{k}</dt>
                <dd className="mb-2 break-all text-slate-600 sm:mb-0">{v}</dd>
              </div>
            ))}
          </dl>
        </details>
      </div>

      <DemoNotice />
    </div>
  );
}
