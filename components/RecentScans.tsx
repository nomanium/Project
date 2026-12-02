"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { clearScans, deleteScan, loadScans, saveScan, STORAGE_EVENT } from "@/lib/storage";
import type { ScanReport } from "@/lib/types";
import { parseScanReport } from "@/lib/validate";
import { formatDate, GradeBadge } from "./ui";

export default function RecentScans() {
  const router = useRouter();
  const [scans, setScans] = useState<ScanReport[] | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const refresh = () => setScans(loadScans());
    refresh();
    window.addEventListener(STORAGE_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(STORAGE_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  async function onImport(e: ChangeEvent<HTMLInputElement>) {
    setImportError(null);
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setImportError("That file is too large to be a scan report.");
      return;
    }
    try {
      const report = parseScanReport(JSON.parse(await file.text()));
      if (!report) throw new Error("bad shape");
      saveScan(report);
      router.push(`/scan/${report.id}`);
    } catch {
      setImportError("That file isn't a valid scan report from this app.");
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 sm:px-5">
        <h2 className="font-semibold">Recent scans</h2>
        <div className="flex items-center gap-3 text-xs">
          <button type="button" onClick={() => fileRef.current?.click()} className="font-medium text-slate-600 hover:text-slate-900">
            Import JSON
          </button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={onImport} />
          {scans && scans.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm("Clear all saved scans from this browser?")) clearScans();
              }}
              className="text-slate-500 hover:text-rose-700"
            >
              Clear all
            </button>
          )}
        </div>
      </div>

      {importError && (
        <p role="alert" className="mx-4 mt-3 rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-800 sm:mx-5">
          {importError}
        </p>
      )}

      {scans === null ? (
        <p className="px-5 py-6 text-sm text-slate-500">Loading…</p>
      ) : scans.length === 0 ? (
        <p className="px-5 py-6 text-sm text-slate-500">No scans yet. Run one above — results are saved in this browser only.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {scans.map((scan) => (
            <li key={scan.id} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 sm:gap-4 sm:px-5">
              <Link href={`/scan/${scan.id}`} className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
                <div className="flex shrink-0 gap-1.5" title="Functionality / Security">
                  <GradeBadge grade={scan.summary.functionalityGrade} label="Functionality" />
                  <GradeBadge grade={scan.summary.securityGrade} label="Security" />
                </div>
                <div className="min-w-0">
                  <p className="truncate font-mono text-sm font-medium">{scan.hostname}</p>
                  <p className="text-xs text-slate-500">
                    {formatDate(scan.scannedAt)}
                    <span className="hidden sm:inline">
                      {" "}
                      · {scan.summary.fail} fail · {scan.summary.warn} warn
                    </span>
                  </p>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => deleteScan(scan.id)}
                aria-label={`Delete scan of ${scan.hostname}`}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-700"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
