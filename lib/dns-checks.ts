// Server-only module. SPF / DMARC lookups via DNS TXT records.
import { Resolver } from "node:dns/promises";
import { siteRoot } from "./html";

export interface TxtLookup {
  name: string;
  records: string[] | null; // null = lookup failed (timeout / SERVFAIL)
}

const EMPTY_CODES = new Set(["ENODATA", "ENOTFOUND", "NXDOMAIN"]);

async function resolveTxt(name: string, timeoutMs: number): Promise<string[] | null> {
  const resolver = new Resolver({ timeout: Math.max(500, Math.min(timeoutMs, 2500)), tries: 1 });
  const timer = new Promise<null>((r) => setTimeout(() => r(null), timeoutMs));
  const lookup = resolver
    .resolveTxt(name)
    .then((rows) => rows.map((parts) => parts.join("")))
    .catch((err: NodeJS.ErrnoException) => (EMPTY_CODES.has(String(err.code)) ? [] : null));
  const result = await Promise.race([lookup, timer]);
  if (result === null) resolver.cancel();
  return result;
}

/** Approximate organizational domain: drop one label for deep subdomains. (No public-suffix list in this demo.) */
function parentDomain(domain: string): string | null {
  const labels = domain.split(".");
  return labels.length > 2 ? labels.slice(1).join(".") : null;
}

export async function lookupEmailRecords(hostname: string, timeoutMs: number) {
  const domain = siteRoot(hostname);
  const parent = parentDomain(domain);

  const [spfTxt, dmarcTxt, parentDmarcTxt] = await Promise.all([
    resolveTxt(domain, timeoutMs),
    resolveTxt(`_dmarc.${domain}`, timeoutMs),
    parent ? resolveTxt(`_dmarc.${parent}`, timeoutMs) : Promise.resolve([] as string[]),
  ]);

  const isDmarc = (r: string) => /^v=dmarc1\b/i.test(r.trim());
  const ownDmarc = dmarcTxt?.filter(isDmarc) ?? [];
  const useParent = ownDmarc.length === 0 && (parentDmarcTxt?.some(isDmarc) ?? false);

  return {
    spf: { name: domain, records: spfTxt === null ? null : spfTxt.filter((r) => /^v=spf1\b/i.test(r.trim())) } as TxtLookup,
    dmarc: (useParent
      ? { name: `_dmarc.${parent}`, records: parentDmarcTxt!.filter(isDmarc) }
      : { name: `_dmarc.${domain}`, records: dmarcTxt === null ? null : ownDmarc }) as TxtLookup,
  };
}
