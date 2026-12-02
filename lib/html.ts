// Lightweight, regex-based HTML helpers. Good enough for a passive demo scan of
// the initial HTML; not a full parser.

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeChar(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeChar(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function safeChar(code: number): string {
  try {
    return String.fromCodePoint(code);
  } catch {
    return "";
  }
}

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i"));
  if (!m) return null;
  return decodeEntities(m[1] ?? m[2] ?? m[3] ?? "");
}

export function extractTitle(html: string): string | null {
  const m = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (!m) return null;
  return decodeEntities(m[1]).replace(/\s+/g, " ").trim();
}

export function extractMetaDescription(html: string): string | null {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    if ((attr(tag, "name") ?? "").toLowerCase() === "description") {
      return (attr(tag, "content") ?? "").replace(/\s+/g, " ").trim();
    }
  }
  return null;
}

/** Strip a leading "www." to compare sites. */
export function siteRoot(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "");
}

/** Same host, the www/non-www twin, or a subdomain of the scanned site. */
export function isSameSite(url: URL, base: URL): boolean {
  const root = siteRoot(base.hostname);
  const h = url.hostname.toLowerCase();
  return siteRoot(h) === root || h.endsWith(`.${root}`);
}

function resolve(raw: string | null, base: URL): URL | null {
  if (!raw) return null;
  const v = raw.trim();
  if (!v || v.startsWith("#") || /^(mailto|tel|javascript|data|blob|sms|ftp):/i.test(v)) return null;
  try {
    const u = new URL(v, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = "";
    return u;
  } catch {
    return null;
  }
}

/**
 * Pick a small sample of same-site links and assets to probe.
 * Third-party URLs are deliberately skipped: the user only vouched for this site.
 */
export function extractSampleUrls(html: string, base: URL, maxLinks = 4, maxAssets = 4): { links: URL[]; assets: URL[] } {
  const seen = new Set<string>([base.toString()]);
  const take = (urls: Array<URL | null>, max: number) => {
    const out: URL[] = [];
    for (const u of urls) {
      if (!u || out.length >= max || !isSameSite(u, base)) continue;
      const key = u.toString();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(u);
    }
    return out;
  };

  const anchors = (html.match(/<a\b[^>]*>/gi) ?? []).map((t) => resolve(attr(t, "href"), base));

  const assetUrls: Array<URL | null> = [];
  for (const t of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = (attr(t, "rel") ?? "").toLowerCase();
    if (/stylesheet|icon|preload|manifest/.test(rel)) assetUrls.push(resolve(attr(t, "href"), base));
  }
  for (const t of html.match(/<(?:script|img|source)\b[^>]*>/gi) ?? []) {
    assetUrls.push(resolve(attr(t, "src"), base));
  }

  return { links: take(anchors, maxLinks), assets: take(assetUrls, maxAssets) };
}

/** http:// subresources referenced from the initial HTML of an HTTPS page. */
export function findMixedContent(html: string): string[] {
  const found: string[] = [];
  for (const t of html.match(/<(?:script|img|iframe|source|video|audio|embed)\b[^>]*>/gi) ?? []) {
    const src = attr(t, "src");
    if (src && /^http:\/\//i.test(src)) found.push(src);
  }
  for (const t of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = (attr(t, "rel") ?? "").toLowerCase();
    const href = attr(t, "href");
    if (href && /^http:\/\//i.test(href) && /stylesheet|icon|preload|manifest/.test(rel)) found.push(href);
  }
  return found;
}
