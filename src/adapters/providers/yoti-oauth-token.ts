import { createSign, createPrivateKey, randomUUID, type KeyObject, constants } from "node:crypto";

const TOKEN_URL = "https://auth.api.yoti.com/v1/oauth/token";
const SCOPE = "avs:sessions:create";
const ASSERTION_TYPE = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";

export interface YotiOAuthConfig {
  sdkId: string;
  privateKeyPem: string;
  scope?: string;
}

interface CachedToken {
  accessToken: string;
  expiresAt: number;
}

function b64url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function parsePrivateKey(value: string): KeyObject {
  const normalized = value.replace(/\\n/g, "\n").trim();
  const pem = normalized.includes("-----BEGIN")
    ? normalized
    : Buffer.from(normalized, "base64").toString("utf8");
  return createPrivateKey(pem);
}

export class YotiOAuthTokenProvider {
  private readonly privateKey: KeyObject;
  private cached?: CachedToken;
  private pending: Promise<string> | undefined;

  constructor(
    private readonly config: YotiOAuthConfig,
    private readonly fetcher: typeof fetch = fetch,
    private readonly now: () => number = Date.now
  ) {
    if (!/^[a-zA-Z0-9-]{14,40}$/.test(config.sdkId) || !config.privateKeyPem.trim()) {
      throw new Error("YOTI_OAUTH_CONFIGURATION_INVALID");
    }
    this.privateKey = parsePrivateKey(config.privateKeyPem);
    if (this.privateKey.asymmetricKeyType !== "rsa") throw new Error("YOTI_OAUTH_RSA_KEY_REQUIRED");
  }

  async getAccessToken(): Promise<string> {
    const nowSeconds = Math.floor(this.now() / 1000);
    if (this.cached && this.cached.expiresAt > nowSeconds + 60) return this.cached.accessToken;
    if (this.pending) return this.pending;
    this.pending = this.fetchToken();
    try { return await this.pending; }
    finally { this.pending = undefined; }
  }

  private async fetchToken(): Promise<string> {
    const issuedAt = Math.floor(this.now() / 1000);
    const audience = TOKEN_URL;
    const sdkPrincipal = `sdk:${this.config.sdkId}`;
    const header = b64url({ alg: "PS384", typ: "JWT" });
    const payload = b64url({
      iss: sdkPrincipal,
      sub: sdkPrincipal,
      aud: audience,
      jti: randomUUID(),
      exp: issuedAt + 1800,
      iat: issuedAt
    });
    const signingInput = `${header}.${payload}`;
    const signer = createSign("RSA-SHA384");
    signer.update(signingInput);
    signer.end();
    const assertion = `${signingInput}.${signer.sign({
      key: this.privateKey,
      padding: constants.RSA_PKCS1_PSS_PADDING,
      saltLength: constants.RSA_PSS_SALTLEN_DIGEST
    }).toString("base64url")}`;

    const form = new URLSearchParams({
      grant_type: "client_credentials",
      scope: this.config.scope ?? SCOPE,
      client_assertion_type: ASSERTION_TYPE,
      client_assertion: assertion,
      comment: "openxxx-avs-sandbox"
    });
    const response = await this.fetcher(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: AbortSignal.timeout(10_000)
    });
    if (!response.ok) throw new Error("YOTI_OAUTH_TOKEN_REQUEST_FAILED");
    const result = await response.json() as Record<string, unknown>;
    if (typeof result.access_token !== "string" || !result.access_token ||
        typeof result.expires_in !== "number" || !Number.isFinite(result.expires_in) ||
        result.expires_in <= 60 || typeof result.scope !== "string" ||
        !result.scope.split(" ").includes(this.config.scope ?? SCOPE)) {
      throw new Error("YOTI_OAUTH_TOKEN_RESPONSE_INVALID");
    }
    this.cached = {
      accessToken: result.access_token,
      expiresAt: Math.floor(this.now() / 1000) + result.expires_in
    };
    return result.access_token;
  }
}
