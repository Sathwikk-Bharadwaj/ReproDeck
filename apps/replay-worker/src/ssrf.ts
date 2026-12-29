import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export interface SsrfPolicy {
  allowedHosts: ReadonlySet<string>;
  allowLoopbackHosts: ReadonlySet<string>;
}

export class ReplayBlockedError extends Error {
  public readonly targetUrl: string;
  public readonly reason: string;

  constructor(targetUrl: string, reason: string) {
    super(`Blocked replay request to ${targetUrl}: ${reason}`);
    this.name = "ReplayBlockedError";
    this.targetUrl = targetUrl;
    this.reason = reason;
  }
}

function parseIpv4(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums;
}

function expandIpv6(ip: string): number[] | null {
  let normalized = ip.toLowerCase().split("%")[0] ?? "";
  // Convert trailing IPv4 in IPv4-mapped / mixed IPv6 form (e.g. ::ffff:127.0.0.1).
  if (normalized.includes(".")) {
    const lastColon = normalized.lastIndexOf(":");
    const v4 = parseIpv4(normalized.slice(lastColon + 1));
    if (!v4) return null;
    const hi = ((v4[0]! << 8) | v4[1]!).toString(16);
    const lo = ((v4[2]! << 8) | v4[3]!).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const halves = normalized.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":").filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 0) return null;
  const groups = [...left, ...Array<string>(Math.max(missing, 0)).fill("0"), ...right];
  if (groups.length !== 8) return null;
  const nums = groups.map((g) => Number.parseInt(g, 16));
  if (nums.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) return null;
  return nums;
}

export function isForbiddenIp(rawIp: string, allowLoopback: boolean): boolean {
  const version = isIP(rawIp);
  if (version === 4) {
    const octets = parseIpv4(rawIp);
    if (!octets) return true;
    const [a = 0, b = 0] = octets;
    if (a === 0) return true; // 0.0.0.0/8 unspecified
    if (a === 127) return !allowLoopback; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 10) return true; // RFC1918 10.0.0.0/8
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918 172.16.0.0/12
    if (a === 192 && b === 168) return true; // RFC1918 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }
  if (version === 6) {
    const g = expandIpv6(rawIp);
    if (!g) return true;
    const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = g;
    // IPv4-mapped IPv6 ::ffff:a.b.c.d
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
      const a = (g6 >> 8) & 0xff;
      const b = g6 & 0xff;
      const c = (g7 >> 8) & 0xff;
      const d = g7 & 0xff;
      return isForbiddenIp(`${a}.${b}.${c}.${d}`, allowLoopback);
    }
    // Unspecified ::
    if (g.every((part) => part === 0)) return true;
    // Loopback ::1
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && g7 === 1) {
      return !allowLoopback;
    }
    // AWS IPv6 instance metadata fd00:ec2::254
    if (g0 === 0xfd00 && g1 === 0x0ec2 && g7 === 0x0254) return true;
    // Link-local fe80::/10
    if ((g0 & 0xffc0) === 0xfe80) return true;
    // Unique local fc00::/7
    if ((g0 & 0xfe00) === 0xfc00) return true;
    // Multicast ff00::/8
    if ((g0 & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

export function normalizeHostname(raw: string): string {
  return raw.trim().toLowerCase().replace(/^\[/, "").replace(/\]$/, "");
}

export async function assertUrlAllowed(
  rawUrl: string,
  policy: SsrfPolicy,
  resolver: (host: string) => Promise<Array<{ address: string }>> = async (host) =>
    lookup(host, { all: true, verbatim: true }),
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ReplayBlockedError(rawUrl, "Invalid URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ReplayBlockedError(rawUrl, `Disallowed scheme '${parsed.protocol}'`);
  }
  if (parsed.username || parsed.password) {
    throw new ReplayBlockedError(rawUrl, "Embedded URL credentials are forbidden");
  }
  const hostname = normalizeHostname(parsed.hostname);
  if (!hostname || !policy.allowedHosts.has(hostname)) {
    throw new ReplayBlockedError(rawUrl, `Host '${hostname}' is not in allowed_hosts`);
  }

  const allowLoopback = policy.allowLoopbackHosts.has(hostname);
  if (isIP(hostname) !== 0) {
    if (isForbiddenIp(hostname, allowLoopback)) {
      throw new ReplayBlockedError(rawUrl, `IP '${hostname}' is blocked by SSRF policy`);
    }
    return parsed;
  }

  let records: Array<{ address: string }>;
  try {
    records = await resolver(hostname);
  } catch {
    throw new ReplayBlockedError(rawUrl, `DNS resolution failed for '${hostname}'`);
  }
  if (records.length === 0) {
    throw new ReplayBlockedError(rawUrl, `No DNS records for '${hostname}'`);
  }
  for (const rec of records) {
    if (isForbiddenIp(rec.address, allowLoopback)) {
      throw new ReplayBlockedError(
        rawUrl,
        `Host '${hostname}' resolved to blocked IP '${rec.address}'`,
      );
    }
  }
  return parsed;
}
