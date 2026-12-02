"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import ReportView from "@/components/ReportView";
import { getScan } from "@/lib/storage";
import type { ScanReport } from "@/lib/types";

function ReportSkeleton() {
  return (
    <div className="animate-pulse space-y-6" aria-busy="true" aria-label="Loading report">
      <div className="h-4 w-32 rounded bg-slate-200" />
      <div className="h-36 rounded-xl bg-slate-200" />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="h-32 rounded-xl bg-slate-200" />
        <div className="h-32 rounded-xl bg-slate-200" />
      </div>
      <div className="h-48 rounded-xl bg-slate-200" />
    </div>
  );
}

export default function ScanReportPage() {
  const params = useParams<{ id: string }>();
  const [report, setReport] = useState<ScanReport | null | undefined>(undefined);

  useEffect(() => {
    setReport(getScan(params.id) ?? null);
  }, [params.id]);

  if (report === undefined) return <ReportSkeleton />;

  if (report === null) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
        <h1 className="text-lg font-semibold">Report not found</h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
          Reports are saved in the browser where the scan ran. This one may have been deleted, created on another device, or saved by an
          older version of the app. You can import a downloaded JSON report from the dashboard.
        </p>
        <Link href="/" className="mt-4 inline-block rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800">
          Back to dashboard
        </Link>
      </div>
    );
  }

  return <ReportView report={report} />;
}
