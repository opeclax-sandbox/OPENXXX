import { createSign, createPrivateKey, type KeyObject } from "node:crypto";

export interface MuxPlaybackSignerConfig {
  signingKeyId: string;
  privateKeyPem: string;
  ttlSeconds?: number;
  playbackRestrictionId?: string;
}

export interface SignedProviderPlayback {
  url: string;
  expiresAt: string;
  provider: "mux";
}

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function decodePrivateKey(value: string) {
  const normalized = value.replace(/\\n/g, "\n").trim();
  const pem = normalized.includes("-----BEGIN")
    ? normalized
    : Buffer.from(normalized, "base64").toString("utf8");
  return createPrivateKey(pem);
}

export class MuxPlaybackSigner {
  private readonly ttlSeconds: number;
  private readonly privateKey: KeyObject;

  constructor(private readonly config: MuxPlaybackSignerConfig, private readonly now: () => number = Date.now) {
    if (!config.signingKeyId.trim() || !config.privateKeyPem.trim()) {
      throw new Error("MUX_SIGNER_CONFIGURATION_INVALID");
    }
    this.privateKey = decodePrivateKey(config.privateKeyPem);
    if (this.privateKey.asymmetricKeyType !== "rsa") throw new Error("MUX_SIGNER_RSA_KEY_REQUIRED");
    this.ttlSeconds = config.ttlSeconds ?? 3600;
    if (!Number.isInteger(this.ttlSeconds) || this.ttlSeconds < 60 || this.ttlSeconds > 86_400) {
      throw new Error("MUX_SIGNER_TTL_INVALID");
    }
  }

  signPlaybackUrl(rawUrl: string): SignedProviderPlayback {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" || url.hostname !== "stream.mux.com" ||
        url.port && url.port !== "443" || url.search || url.hash || !/^\/[A-Za-z0-9_-]{10,128}\.m3u8$/.test(url.pathname)) {
      throw new Error("MUX_SIGNED_PLAYBACK_URL_INVALID");
    }
    const playbackId = url.pathname.slice(1, -5);
    const exp = Math.floor(this.now() / 1000) + this.ttlSeconds;
    const header = encode({ alg: "RS256", typ: "JWT" });
    const claims = {
      sub: playbackId,
      aud: "v",
      exp,
      kid: this.config.signingKeyId,
      ...(this.config.playbackRestrictionId ? { playback_restriction_id: this.config.playbackRestrictionId } : {})
    };
    const payload = encode(claims);
    const signingInput = `${header}.${payload}`;
    const signer = createSign("RSA-SHA256");
    signer.update(signingInput);
    signer.end();
    const token = `${signingInput}.${signer.sign(this.privateKey).toString("base64url")}`;
    const signedUrl = new URL(`https://stream.mux.com/${playbackId}.m3u8`);
    signedUrl.searchParams.set("token", token);
    return { url: signedUrl.toString(), expiresAt: new Date(exp * 1000).toISOString(), provider: "mux" };
  }
}
