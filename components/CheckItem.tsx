import { impactFor } from "@/lib/report-meta";
import type { CheckResult } from "@/lib/types";
import { StatusPill, statusStyles } from "./ui";

/** Full card for warnings and failures: what we found, why it matters, how to fix. */
export function IssueCard({ check }: { check: CheckResult }) {
  return (
    <li className={`min-w-0 rounded-lg border border-l-4 border-slate-200 bg-white p-4 ${statusStyles[check.status].border}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="font-medium text-slate-900">{check.title}</h4>
          <p className="text-xs text-slate-400">{check.category}</p>
        </div>
        <StatusPill status={check.status} />
      </div>

      <dl className="mt-3 space-y-3 text-sm">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">What we found</dt>
          <dd className="mt-0.5 break-words text-slate-700">{check.detail}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Why it matters</dt>
          <dd className="mt-0.5 text-slate-700">{impactFor(check)}</dd>
        </div>
        {check.remediation && (
          <div className="rounded-md bg-slate-50 p-3">
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-600">How to fix</dt>
            <dd className="mt-0.5 text-slate-800">{check.remediation}</dd>
          </div>
        )}
      </dl>
    </li>
  );
}

/** Compact row for passing checks. */
export function PassRow({ check }: { check: CheckResult }) {
  return (
    <li className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:gap-3">
      <span className="flex shrink-0 items-center gap-2 text-sm font-medium text-slate-800 sm:w-64">
        <span className="text-emerald-600" aria-hidden>
          ✓
        </span>
        {check.title}
      </span>
      <span className="min-w-0 break-words pl-6 text-xs text-slate-500 sm:pl-0">{check.detail}</span>
    </li>
  );
}
