"use client";

import Link from "next/link";

// Catches unexpected rendering errors (e.g. a corrupted saved report) instead of a blank page.
export default function ReportError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center sm:p-8">
      <h1 className="text-lg font-semibold text-rose-900">This report couldn&apos;t be displayed</h1>
      <p className="mx-auto mt-2 max-w-md text-sm text-rose-800">The saved data may be damaged. Try again, or run a fresh scan from the dashboard.</p>
      <div className="mt-4 flex justify-center gap-2">
        <button type="button" onClick={reset} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800">
          Try again
        </button>
        <Link href="/" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50">
          Dashboard
        </Link>
      </div>
    </div>
  );
}
