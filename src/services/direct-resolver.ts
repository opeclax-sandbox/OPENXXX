import type { Source } from "../domain/types.js";

export class ResolverError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "ResolverError";
  }
}

function isPrivateIpv4(host: string): boolean {
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function validateProviderUrl(raw: string, allowlist: string[]): URL {
  let url: URL;
  try { url = new URL(raw); } catch { throw new ResolverError("Invalid source URL", "INVALID_URL"); }

  if (url.protocol !== "https:") throw new ResolverError("Only HTTPS provider URLs are accepted", "UNSAFE_SCHEME");
  if (url.username || url.password) throw new ResolverError("Embedded URL credentials are forbidden", "URL_CREDENTIALS");
  if (url.port && url.port !== "443") throw new ResolverError("Non-standard ports are forbidden", "UNSAFE_PORT");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || isPrivateIpv4(host) || host.startsWith("[")) {
    throw new ResolverError("Local and private network targets are forbidden", "PRIVATE_HOST");
  }
  const allowed = allowlist.some((entry) => host === entry.toLowerCase());
  if (!allowed) throw new ResolverError("Provider host is not allowlisted", "HOST_NOT_ALLOWED");
  return url;
}

export class DirectStreamingResolver {
  constructor(private readonly allowlist: string[]) {}

  resolve(source: Source): { url: string; protocol: Source["protocol"] } {
    if (!source.enabled) throw new ResolverError("Source is disabled", "SOURCE_DISABLED");
    if (source.rights.status !== "approved" || !source.rights.canStream) {
      throw new ResolverError("Streaming rights are not approved", "RIGHTS_DENIED");
    }
    const url = validateProviderUrl(source.url, this.allowlist);
    return { url: url.toString(), protocol: source.protocol };
  }
}
