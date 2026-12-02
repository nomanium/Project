import type { CheckStatus, ScanReport } from "@/lib/types";

type Grade = ScanReport["grade"];

export const gradeStyles: Record<Grade, { badge: string; bar: string; text: string }> = {
  A: { badge: "bg-emerald-100 text-emerald-800 ring-emerald-300", bar: "bg-emerald-500", text: "text-emerald-700" },
  B: { badge: "bg-lime-100 text-lime-800 ring-lime-300", bar: "bg-lime-500", text: "text-lime-700" },
  C: { badge: "bg-amber-100 text-amber-800 ring-amber-300", bar: "bg-amber-500", text: "text-amber-700" },
  D: { badge: "bg-orange-100 text-orange-800 ring-orange-300", bar: "bg-orange-500", text: "text-orange-700" },
  F: { badge: "bg-rose-100 text-rose-800 ring-rose-300", bar: "bg-rose-500", text: "text-rose-700" },
};

const badgeSizes = { sm: "h-9 w-9 text-base", md: "h-12 w-12 text-2xl", lg: "h-16 w-16 text-3xl" };

export function GradeBadge({ grade, size = "sm", label }: { grade: Grade; size?: keyof typeof badgeSizes; label?: string }) {
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-lg font-bold ring-1 ${badgeSizes[size]} ${gradeStyles[grade].badge}`}
      aria-label={`${label ? `${label} ` : ""}grade ${grade}`}
      role="img"
    >
      {grade}
    </span>
  );
}

export const statusStyles: Record<CheckStatus, { label: string; pill: string; icon: string; border: string; heading: string }> = {
  fail: { label: "Fail", pill: "bg-rose-100 text-rose-800", icon: "✕", border: "border-l-rose-500", heading: "text-rose-700" },
  warn: { label: "Warning", pill: "bg-amber-100 text-amber-800", icon: "!", border: "border-l-amber-500", heading: "text-amber-700" },
  pass: { label: "Pass", pill: "bg-emerald-100 text-emerald-800", icon: "✓", border: "border-l-emerald-500", heading: "text-emerald-700" },
};

export function StatusPill({ status }: { status: CheckStatus }) {
  const s = statusStyles[status];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${s.pill}`}>
      <span aria-hidden>{s.icon}</span>
      {s.label}
    </span>
  );
}

export function formatDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unknown date";
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function Spinner({ className = "" }: { className?: string }) {
  return <span className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} aria-hidden />;
}
