import DemoNotice from "@/components/DemoNotice";
import RecentScans from "@/components/RecentScans";
import ScanForm from "@/components/ScanForm";

const checksList = [
  ["Availability & speed", "HTTP status, HTTP→HTTPS redirect, and time to first byte."],
  ["Page basics", "Title and meta description, plus a small sample of same-site links and assets."],
  ["HTTPS & headers", "HTTPS, HSTS, CSP, X-Frame-Options, nosniff, Referrer- and Permissions-Policy."],
  ["Cookies & disclosure", "Secure/HttpOnly/SameSite flags and exposed server or framework versions."],
  ["Email DNS", "SPF and DMARC TXT records for the domain."],
];

export default function HomePage() {
  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-3xl font-bold tracking-tight">Website security check</h1>
        <p className="mt-2 max-w-2xl text-slate-600">
          Enter a domain to run a quick, passive review of its HTTPS setup and security headers. Reports are saved in your browser so you
          can compare runs over time.
        </p>
      </section>

      <DemoNotice />
      <ScanForm />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <RecentScans />
        <aside className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold">What gets checked</h2>
          <ul className="mt-3 space-y-3">
            {checksList.map(([title, desc]) => (
              <li key={title}>
                <p className="text-sm font-medium">{title}</p>
                <p className="text-xs text-slate-500">{desc}</p>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
