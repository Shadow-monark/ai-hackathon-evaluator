import dns from "node:dns/promises";
import net from "node:net";

const BLOCKED_HOSTNAMES = new Set([
  "metadata.google.internal",
  "metadata.goog",
  "169.254.169.254",
  "100.100.100.200",
]);

function ipv4ToInt(ip: string): number {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return -1;
  }
  return (
    ((parts[0] << 24) >>> 0) +
    ((parts[1] << 16) >>> 0) +
    ((parts[2] << 8) >>> 0) +
    (parts[3] >>> 0)
  );
}

/**
 * Checks whether an IPv4 or IPv6 literal falls inside loopback, private, link-local, or reserved ranges.
 */
export function isPrivateOrReservedIp(
  rawIp: string,
  options?: { allowLoopback?: boolean }
): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const version = net.isIP(ip);
  if (version === 0) return true;

  if (version === 6) {
    if (ip.startsWith("::ffff:")) {
      return isPrivateOrReservedIp(ip.slice(7), options);
    }
    if (ip === "::" || ip === "::1") {
      return !options?.allowLoopback || ip === "::";
    }
    if (ip.startsWith("fe8") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb")) {
      return true;
    }
    if (ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("ff")) {
      return true;
    }
    return false;
  }

  const n = ipv4ToInt(ip);
  if (n < 0) return true;
  const first = (n >>> 24) & 0xff;
  const second = (n >>> 16) & 0xff;

  if (first === 0) return true; // 0.0.0.0/8
  if (first === 127) return !options?.allowLoopback; // 127.0.0.0/8
  if (first === 10) return true; // 10.0.0.0/8
  if (first === 169 && second === 254) return true; // 169.254.0.0/16 cloud metadata / link-local
  if (first === 172 && second >= 16 && second <= 31) return true; // 172.16.0.0/12
  if (first === 192 && second === 168) return true; // 192.168.0.0/16
  if (first === 100 && second >= 64 && second <= 127) return true; // 100.64.0.0/10 CGNAT
  if (first === 192 && second === 0) return true; // IETF / TEST-NET
  if (first >= 224) return true; // Multicast / Reserved

  return false;
}

/**
 * Validates that an external HTTP/HTTPS URL does not target internal networks or cloud metadata (SSRF protection).
 */
export async function assertSafeExternalUrl(
  rawUrl: string,
  options?: { allowLocalhost?: boolean; skipDnsLookup?: boolean }
): Promise<URL> {
  const trimmed = String(rawUrl ?? "").trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid URL format");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are permitted");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Embedded URL credentials are not permitted");
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname) {
    throw new Error("URL hostname is empty");
  }
  if (BLOCKED_HOSTNAMES.has(hostname)) {
    throw new Error("Blocked metadata or restricted hostname");
  }

  const isLocalName =
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal");

  if (isLocalName && !options?.allowLocalhost) {
    throw new Error("Local/internal hostnames are blocked by SSRF policy");
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname, { allowLoopback: options?.allowLocalhost })) {
      throw new Error(`Private or reserved IP (${hostname}) is blocked by SSRF policy`);
    }
    return parsed;
  }

  if (!options?.skipDnsLookup && !(isLocalName && options?.allowLocalhost)) {
    let records: Array<{ address: string }>;
    try {
      records = await dns.lookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new Error(`Unable to resolve hostname: ${hostname}`);
    }
    if (!records.length) {
      throw new Error(`Hostname resolved to no addresses: ${hostname}`);
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address, { allowLoopback: options?.allowLocalhost })) {
        throw new Error(
          `Hostname ${hostname} resolved to blocked private/reserved IP`
        );
      }
    }
  }

  return parsed;
}

/**
 * Performs an HTTP fetch while re-validating the URL and every redirect target against SSRF rules.
 */
export async function safeExternalFetch(
  rawUrl: string,
  init: RequestInit,
  timeoutMs = 9000,
  options?: { allowLocalhost?: boolean; maxRedirects?: number }
): Promise<Response> {
  const maxRedirects = options?.maxRedirects ?? 3;
  let currentUrl = (
    await assertSafeExternalUrl(rawUrl, { allowLocalhost: options?.allowLocalhost })
  ).toString();

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(currentUrl, {
        ...init,
        redirect: "manual",
        signal: controller.signal,
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location || hop === maxRedirects) {
          return res;
        }
        const nextUrl = new URL(location, currentUrl).toString();
        currentUrl = (
          await assertSafeExternalUrl(nextUrl, {
            allowLocalhost: options?.allowLocalhost,
          })
        ).toString();
        continue;
      }

      return res;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error("Maximum redirects exceeded");
}
