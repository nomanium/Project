// Shared (client + server) input normalization. The server re-validates with DNS.

export function hasExplicitScheme(input: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(input.trim());
}

/** Turn "example.com", "Example.com/path", or "https://example.com" into a clean URL. */
export function normalizeTarget(input: string): URL {
  const trimmed = input.trim();
  if (!trimmed) throw new Error("Enter a domain or URL.");
  if (trimmed.length > 2048) throw new Error("That URL is too long.");
  if (/\s/.test(trimmed)) throw new Error("URLs can't contain spaces.");

  const withScheme = hasExplicitScheme(trimmed) ? trimmed : `https://${trimmed}`;

  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error("That doesn't look like a valid domain or URL.");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs can be scanned.");
  }
  if (url.username || url.password) {
    throw new Error("URLs containing a username or password are not allowed.");
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new Error("Only the standard web ports (80 and 443) can be scanned.");
  }

  const host = url.hostname.toLowerCase();
  const isIpLiteral = host.startsWith("[") || /^\d+\.\d+\.\d+\.\d+$/.test(host);
  if (!isIpLiteral && (!host.includes(".") || host.endsWith("."))) {
    throw new Error("Enter a public domain name, such as example.com.");
  }
  if (host === "localhost" || host.endsWith(".localhost")) {
    throw new Error("Localhost can't be scanned.");
  }

  url.hash = "";
  return url;
}
