// Browser-only helpers (localStorage). Call from client components.
import type { ScanReport } from "./types";
import { parseScanReport } from "./validate";

const KEY = "site-check-demo:scans";
const MAX_SCANS = 20;
export const STORAGE_EVENT = "site-check-demo:updated";

export function loadScans(): ScanReport[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Drop anything malformed or saved by an older version of the app.
    return parsed.map(parseScanReport).filter((s): s is ScanReport => s !== null);
  } catch {
    return [];
  }
}

function persist(scans: ScanReport[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(scans.slice(0, MAX_SCANS)));
    window.dispatchEvent(new Event(STORAGE_EVENT));
  } catch {
    // Storage may be full or disabled; the demo keeps working without history.
  }
}

export function saveScan(scan: ScanReport) {
  persist([scan, ...loadScans().filter((s) => s.id !== scan.id)]);
}

export function getScan(id: string): ScanReport | undefined {
  return loadScans().find((s) => s.id === id);
}

export function deleteScan(id: string) {
  persist(loadScans().filter((s) => s.id !== id));
}

export function clearScans() {
  persist([]);
}
