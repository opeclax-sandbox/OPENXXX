import { createHmac, timingSafeEqual } from "node:crypto";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { Readable } from "node:stream";

interface HlsCapability {
  v: 1;
  objectKey: string;
  rootPrefix: string;
  viewerId: string;
  exp: number;
}

export interface HlsObjectReader {
  getObject(bucket: string, key: string, range?: string): Promise<{
    body: Readable | Uint8Array | undefined;
    contentLength?: number;
    contentRange?: string;
    etag?: string;
  }>;
}

export interface R2HlsConfig {
  accountId: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  tokenSecret: string;
  publicBaseUrl: string;
  ttlSeconds?: number;
}

export interface HlsObjectResponse {
  objectKey: string;
  contentType: string;
  contentLength?: number;
  contentRange?: string;
  etag?: string;
  body?: Readable | Uint8Array;
  manifest?: string;
}

function assertObjectKey(key: string): void {
  if (!key || key.length > 1024 || key.startsWith("/") || key.includes("\\") ||
      /[?#%]/.test(key) || key.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new Error("HLS_OBJECT_KEY_INVALID");
  }
}

function b64url(value: Buffer | string): string {
  return Buffer.from(value).toString("base64url");
}

function contentTypeFor(key: string): string {
  const ext = key.split(".").pop()?.toLowerCase();
  if (ext === "m3u8") return "application/vnd.apple.mpegurl";
  if (ext === "m4s" || ext === "mp4") return "video/iso.segment";
  if (ext === "ts") return "video/mp2t";
  if (ext === "vtt") return "text/vtt";
  if (ext === "key") return "application/octet-stream";
  throw new Error("HLS_OBJECT_EXTENSION_UNSUPPORTED");
}

export function resolveHlsReference(currentKey: string, rootPrefix: string, reference: string): string {
  if (!reference || reference.length > 2048 || reference.startsWith("/") ||
      reference.includes("\\") || /[?#%]/.test(reference) ||
      /^[a-z][a-z0-9+.-]*:/i.test(reference)) {
    throw new Error("HLS_REFERENCE_UNSAFE");
  }
  const base = currentKey.slice(0, currentKey.lastIndexOf("/") + 1);
  const parts = [...base.split("/").filter(Boolean)];
  for (const part of reference.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) throw new Error("HLS_REFERENCE_OUTSIDE_ROOT");
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  const resolved = parts.join("/");
  if (!resolved.startsWith(rootPrefix) || resolved === rootPrefix) {
    throw new Error("HLS_REFERENCE_OUTSIDE_ROOT");
  }
  assertObjectKey(resolved);
  return resolved;
}

export function rewriteHlsManifest(
  manifest: string,
  currentKey: string,
  rootPrefix: string,
  signReference: (key: string) => string
): string {
  if (manifest.length > 2_000_000 || !manifest.startsWith("#EXTM3U")) {
    throw new Error("HLS_MANIFEST_INVALID");
  }
  const rewrite = (uri: string) => signReference(resolveHlsReference(currentKey, rootPrefix, uri));
  return manifest.split(/\r?\n/).map((line) => {
    if (!line) return line;
    if (line.startsWith("#")) {
      return line.replace(/URI="([^"]+)"/g, (_match, uri: string) => `URI="${rewrite(uri)}"`);
    }
    return rewrite(line.trim());
  }).join("\n");
}

export class R2HlsGateway {
  private readonly ttlSeconds: number;

  constructor(
    private readonly config: R2HlsConfig,
    private readonly reader: HlsObjectReader,
    private readonly now: () => number = Date.now
  ) {
    if (!/^[a-f0-9]{32}$/i.test(config.accountId) || !config.bucket ||
        !config.accessKeyId || !config.secretAccessKey || Buffer.byteLength(config.tokenSecret) < 32) {
      throw new Error("R2_HLS_CONFIGURATION_INVALID");
    }
    const base = new URL(config.publicBaseUrl);
    if (base.protocol !== "https:") throw new Error("R2_HLS_PUBLIC_BASE_URL_MUST_USE_HTTPS");
    this.ttlSeconds = config.ttlSeconds ?? 21_600;
    if (!Number.isInteger(this.ttlSeconds) || this.ttlSeconds < 60 || this.ttlSeconds > 86_400) {
      throw new Error("R2_HLS_TTL_INVALID");
    }
  }

  createManifestUrl(objectKey: string, viewerId: string): { url: string; expiresAt: string } {
    assertObjectKey(objectKey);
    if (!objectKey.toLowerCase().endsWith(".m3u8") || !viewerId) throw new Error("HLS_MANIFEST_ROOT_INVALID");
    const rootPrefix = objectKey.slice(0, objectKey.lastIndexOf("/") + 1);
    const exp = Math.floor(this.now() / 1000) + this.ttlSeconds;
    const token = this.issue({ v: 1, objectKey, rootPrefix, viewerId, exp });
    const base = this.config.publicBaseUrl.replace(/\/$/, "");
    return {
      url: `${base}/v1/managed/hls/${token}`,
      expiresAt: new Date(exp * 1000).toISOString()
    };
  }

  async getObject(token: string, range?: string): Promise<HlsObjectResponse> {
    const capability = this.verify(token);
    const result = await this.reader.getObject(this.config.bucket, capability.objectKey, range);
    const contentType = contentTypeFor(capability.objectKey);
    if (contentType === "application/vnd.apple.mpegurl") {
      const text = await this.readManifest(result.body);
      const manifest = rewriteHlsManifest(text, capability.objectKey, capability.rootPrefix, (key) => {
        const child = this.issue({ ...capability, objectKey: key });
        return `/v1/managed/hls/${child}`;
      });
      return { objectKey: capability.objectKey, contentType, manifest };
    }
    return {
      objectKey: capability.objectKey,
      contentType,
      ...(result.contentLength !== undefined ? { contentLength: result.contentLength } : {}),
      ...(result.contentRange ? { contentRange: result.contentRange } : {}),
      ...(result.etag ? { etag: result.etag } : {}),
      ...(result.body ? { body: result.body } : {})
    };
  }

  private issue(payload: HlsCapability): string {
    const encoded = b64url(JSON.stringify(payload));
    const signature = createHmac("sha256", this.config.tokenSecret).update(encoded).digest();
    return `${encoded}.${b64url(signature)}`;
  }

  private verify(token: string): HlsCapability {
    if (token.length > 4096 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
      throw new Error("HLS_TOKEN_INVALID");
    }
    const [encoded, signature] = token.split(".");
    const expected = createHmac("sha256", this.config.tokenSecret).update(encoded!).digest();
    const supplied = Buffer.from(signature!, "base64url");
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new Error("HLS_TOKEN_INVALID");
    }
    let payload: HlsCapability;
    try { payload = JSON.parse(Buffer.from(encoded!, "base64url").toString("utf8")) as HlsCapability; }
    catch { throw new Error("HLS_TOKEN_INVALID"); }
    if (payload.v !== 1 || typeof payload.objectKey !== "string" ||
        typeof payload.rootPrefix !== "string" || typeof payload.viewerId !== "string" ||
        !Number.isInteger(payload.exp) || payload.exp <= Math.floor(this.now() / 1000)) {
      throw new Error("HLS_TOKEN_EXPIRED_OR_INVALID");
    }
    assertObjectKey(payload.objectKey);
    if (!payload.objectKey.startsWith(payload.rootPrefix) || !payload.rootPrefix.endsWith("/")) {
      throw new Error("HLS_TOKEN_SCOPE_INVALID");
    }
    return payload;
  }

  private async readManifest(body: Readable | Uint8Array | undefined): Promise<string> {
    if (!body) throw new Error("HLS_MANIFEST_MISSING");
    if (body instanceof Uint8Array) {
      if (body.byteLength > 2_000_000) throw new Error("HLS_MANIFEST_TOO_LARGE");
      return Buffer.from(body).toString("utf8");
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of body) {
      const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += part.length;
      if (size > 2_000_000) throw new Error("HLS_MANIFEST_TOO_LARGE");
      chunks.push(part);
    }
    return Buffer.concat(chunks).toString("utf8");
  }
}

export function createR2HlsGateway(config: R2HlsConfig): R2HlsGateway {
  const client = new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey }
  });
  const reader: HlsObjectReader = {
    async getObject(bucket, key, range) {
      const result = await client.send(new GetObjectCommand({
        Bucket: bucket, Key: key, ...(range ? { Range: range } : {})
      }));
      return {
        body: result.Body as Readable | undefined,
        ...(result.ContentLength !== undefined ? { contentLength: result.ContentLength } : {}),
        ...(result.ContentRange ? { contentRange: result.ContentRange } : {}),
        ...(result.ETag ? { etag: result.ETag } : {})
      };
    }
  };
  return new R2HlsGateway(config, reader);
}
