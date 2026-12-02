// Server-only module. SSRF protection for outbound scan requests.
//
// Two layers:
//  1. assertPublicHost(): validates a hostname up front (clear error messages).
//  2. guardedLookup(): plugged into every outbound socket, so the IP that is
//     actually connected to is checked at connect time. This also defeats
//     DNS-rebinding tricks where a name resolves publicly first, then privately.
import dns from "node:dns";
import net from "node:net";

export class BlockedTargetError extends Error {
  code = "EBLOCKED";
  constructor(message: string) {
    super(message);
    this.name = "BlockedTargetError";
  }
}

/* ------------------------------ IPv4 ---------------------------------- */

function parseIPv4(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const bytes = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return bytes.every((b) => b >= 0 && b <= 255) ? bytes : null;
}

const toInt = (b: number[]) => ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;

// Everything that is not routable public unicast.
const BLOCKED_V4: Array<[string, number]> = [
  ["0.0.0.0", 8], // "this" network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, incl. cloud metadata 169.254.169.254
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // TEST-NET-1
  ["192.88.99.0", 24], // 6to4 relay anycast
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // TEST-NET-2
  ["203.0.113.0", 24], // TEST-NET-3
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
];

const BLOCKED_V4_PARSED = BLOCKED_V4.map(([base, bits]) => {
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  // `>>> 0` keeps this unsigned; a signed result would silently miss ranges with a first octet ≥ 128.
  return { net: (toInt(parseIPv4(base)!) & mask) >>> 0, mask };
});

function isBlockedV4Bytes(b: number[]): boolean {
  const v = toInt(b);
  return BLOCKED_V4_PARSED.some(({ net, mask }) => (v & mask) >>> 0 === net);
}

/* ------------------------------ IPv6 ---------------------------------- */

function parseIPv6(input: string): number[] | null {
  let ip = input.replace(/^\[|\]$/g, "");
  const zone = ip.indexOf("%");
  if (zone !== -1) ip = ip.slice(0, zone);

  // Rewrite an embedded dotted IPv4 tail (::ffff:1.2.3.4) as two hextets.
  const lastColon = ip.lastIndexOf(":");
  const last = ip.slice(lastColon + 1);
  if (last.includes(".")) {
    const v4 = parseIPv4(last);
    if (!v4) return null;
    const hex = (n: number) => n.toString(16);
    ip = `${ip.slice(0, lastColon + 1)}${hex((v4[0] << 8) | v4[1])}:${hex((v4[2] << 8) | v4[3])}`;
  }

  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const parse = (s: string) => (s === "" ? [] : s.split(":"));
  const head = parse(halves[0]);
  const rest = halves.length === 2 ? parse(halves[1]) : [];
  if (![...head, ...rest].every((h) => /^[0-9a-f]{1,4}$/i.test(h))) return null;

  const explicit = head.length + rest.length;
  if (halves.length === 1 ? explicit !== 8 : explicit > 7) return null;

  const hextets = [...head, ...new Array<string>(8 - explicit).fill("0"), ...rest].map((h) => parseInt(h, 16));
  return hextets.flatMap((h) => [h >> 8, h & 0xff]);
}

function isBlockedV6Bytes(b: number[]): boolean {
  const zeros = (from: number, to: number) => b.slice(from, to).every((x) => x === 0);

  // ::ffff:a.b.c.d (IPv4-mapped) and ::a.b.c.d (IPv4-compatible, deprecated): judge the embedded IPv4.
  if (zeros(0, 10) && b[10] === 0xff && b[11] === 0xff) return isBlockedV4Bytes(b.slice(12));
  if (zeros(0, 12)) return true; // ::, ::1, and ::a.b.c.d
  // 64:ff9b::/96 well-known NAT64 prefix: judge the embedded IPv4.
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && zeros(4, 12)) return isBlockedV4Bytes(b.slice(12));
  // 2002::/16 6to4: judge the embedded IPv4.
  if (b[0] === 0x20 && b[1] === 0x02) return isBlockedV4Bytes(b.slice(2, 6));

  // Only global unicast 2000::/3 is allowed beyond this point.
  // This excludes fc00::/7 (unique local), fe80::/10 (link-local), fec0::/10 (site-local),
  // ff00::/8 (multicast), 64:ff9b:1::/48 (local NAT64), 100::/64 (discard) and more.
  if ((b[0] & 0xe0) !== 0x20) return true;

  // Special-purpose blocks inside 2000::/3
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x00) return true; // 2001::/32 Teredo
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return true; // 2001:db8::/32 documentation
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && (b[3] & 0xf0) === 0x10) return true; // 2001:10::/28 ORCHID
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && (b[3] & 0xf0) === 0x20) return true; // 2001:20::/28 ORCHIDv2
  if (b[0] === 0x3f && b[1] === 0xff && (b[2] & 0xf0) === 0x00) return true; // 3fff::/20 documentation
  return false;
}

/** True when an IP literal is anything other than public, routable unicast. Unparseable → blocked. */
export function isBlockedAddress(ip: string): boolean {
  const bare = ip.replace(/^\[|\]$/g, "");
  if (net.isIPv4(bare)) {
    const b = parseIPv4(bare);
    return !b || isBlockedV4Bytes(b);
  }
  if (net.isIPv6(bare.split("%")[0])) {
    const b = parseIPv6(bare);
    return !b || isBlockedV6Bytes(b);
  }
  return true;
}

/* ---------------------------- hostnames -------------------------------- */

const BLOCKED_SUFFIXES = [
  "localhost",
  "local",
  "internal",
  "intranet",
  "lan",
  "home",
  "corp",
  "localdomain",
  "home.arpa",
  "in-addr.arpa",
  "ip6.arpa",
  "test",
  "invalid",
  "example",
];

export function isBlockedHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  return BLOCKED_SUFFIXES.some((s) => h === s || h.endsWith(`.${s}`));
}

/** Up-front validation with friendly errors. The connect-time guard below is the hard enforcement. */
export async function assertPublicHost(hostname: string): Promise<void> {
  const host = hostname.replace(/^\[|\]$/g, "");

  if (isBlockedHostname(host)) {
    throw new BlockedTargetError("Local, internal, or reserved hostnames can't be scanned.");
  }
  if (net.isIP(host)) {
    if (isBlockedAddress(host)) throw new BlockedTargetError("Private, loopback, link-local, or reserved IP addresses can't be scanned.");
    return;
  }

  let addresses: dns.LookupAddress[];
  try {
    addresses = await dns.promises.lookup(host, { all: true, verbatim: true });
  } catch (err) {
    const e = new Error(`Couldn't resolve ${host}. Check the domain name.`) as NodeJS.ErrnoException;
    e.code = (err as NodeJS.ErrnoException).code ?? "ENOTFOUND";
    throw e;
  }
  if (addresses.length === 0 || addresses.some((a) => isBlockedAddress(a.address))) {
    throw new BlockedTargetError(`${host} resolves to a private, loopback, or reserved address and can't be scanned.`);
  }
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void;

/**
 * Drop-in replacement for dns.lookup used by http/https sockets.
 * Rejects the connection if ANY resolved address is non-public.
 */
export function guardedLookup(hostname: string, options: dns.LookupOptions | number, callback: LookupCallback): void {
  const opts: dns.LookupOptions = typeof options === "number" ? { family: options } : { ...options };
  if (isBlockedHostname(hostname)) {
    callback(new BlockedTargetError(`Blocked connection to internal hostname ${hostname}.`), "", 0);
    return;
  }
  dns.lookup(hostname, { ...opts, all: true, verbatim: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    const list = addresses as dns.LookupAddress[];
    if (list.length === 0 || list.some((a) => isBlockedAddress(a.address))) {
      return callback(new BlockedTargetError(`Blocked: ${hostname} resolves to a private or reserved address.`), "", 0);
    }
    if (opts.all) callback(null, list);
    else callback(null, list[0].address, list[0].family);
  });
}
