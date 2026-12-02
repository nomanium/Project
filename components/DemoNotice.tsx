export default function DemoNotice() {
  return (
    <div role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <p className="font-semibold">This is a demo that runs passive checks only.</p>
      <p className="mt-1">
        A scan makes a handful of ordinary requests to the domain you submit — the page itself, its http:// version, and up to eight
        same-site links or files — plus public DNS lookups for SPF and DMARC. It reviews HTTPS, security headers, cookie flags, and other
        publicly visible signals. It does not attempt logins, send attack payloads, scan ports, or crawl the site.{" "}
        <strong>Only test sites you own or have explicit permission to check.</strong>
      </p>
    </div>
  );
}
