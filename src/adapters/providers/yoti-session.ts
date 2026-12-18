import { createHash, randomUUID, sign as cryptoSign, constants } from "node:crypto";

export type YotiEnvironment = "production" | "sandbox";

export interface YotiAgeSessionConfig {
  apiToken?: string;
  getAccessToken?: () => Promise<string>;
  sdkId: string;
  notificationUrl: string;
  environment?: YotiEnvironment;
  ttlSeconds?: number;
}

export interface YotiAgeSession {
  sessionId: string;
  referenceId: string;
  expiresAt: string;
  userUrl: string;
}

const ENDPOINTS: Record<YotiEnvironment, { sessions: string; userView: string }> = {
  production: {
    sessions: "https://age.yoti.com/api/v1/sessions",
    userView: "https://age.yoti.com"
  },
  sandbox: {
    sessions: "https://age.yoti.com/sandbox/api/v1/sessions",
    userView: "https://age.yoti.com/sandbox"
  }
};

export async function createYotiAgeSession(
  config: YotiAgeSessionConfig,
  referenceId: string,
  fetcher: typeof fetch = fetch
): Promise<YotiAgeSession> {
  const environment = config.environment ?? "production";
  if ((!config.apiToken && !config.getAccessToken) || !/^[a-zA-Z0-9_-]{14,40}$/.test(config.sdkId) ||
      !(environment in ENDPOINTS)) {
    throw new Error("YOTI_CONFIGURATION_INVALID");
  }
  const notification = new URL(config.notificationUrl);
  if (notification.protocol !== "https:") throw new Error("YOTI_NOTIFICATION_URL_MUST_USE_HTTPS");
  if (!/^[0-9a-f-]{36}$/i.test(referenceId)) throw new Error("YOTI_REFERENCE_ID_INVALID");
  const ttl = config.ttlSeconds ?? 900;
  if (!Number.isInteger(ttl) || ttl < 60 || ttl > 86_400) throw new Error("YOTI_SESSION_TTL_INVALID");

  const endpoint = ENDPOINTS[environment];
  const accessToken = config.getAccessToken ? await config.getAccessToken() : config.apiToken!;
  const response = await fetcher(endpoint.sessions, {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "yoti-sdk-id": config.sdkId,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "OVER",
      age_estimation: { allowed: true, threshold: 18, retry_enabled: false, retry_limit: 1 },
      digital_id: { allowed: true, threshold: 18, retry_enabled: false, retry_limit: 1 },
      doc_scan: { allowed: true, threshold: 18, retry_enabled: false, retry_limit: 1 },
      ttl,
      reference_id: referenceId,
      notification_url: config.notificationUrl,
      retry_enabled: false,
      resume_enabled: false,
      synchronous_checks: true
    }),
    signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) throw new Error("YOTI_SESSION_CREATE_FAILED");
  const payload = await response.json() as Record<string, unknown>;
  if (typeof payload.id !== "string" || typeof payload.expires_at !== "string" ||
      !Number.isFinite(Date.parse(payload.expires_at))) {
    throw new Error("YOTI_SESSION_RESPONSE_INVALID");
  }
  const userUrl = new URL(endpoint.userView);
  userUrl.searchParams.set("sessionId", payload.id);
  userUrl.searchParams.set("sdkId", config.sdkId);
  return {
    sessionId: payload.id,
    referenceId,
    expiresAt: payload.expires_at,
    userUrl: userUrl.toString()
  };
}


export interface YotiSandboxOAuthConfig {
  sdkId: string;
  privateKeyPem: string;
}

interface CachedYotiToken {
  accessToken: string;
  expiresAt: number;
}

const YOTI_AUTH_URL = "https://auth.api.yoti.com/v1/oauth/token";
const yotiTokenCache = new Map<string, CachedYotiToken>();

function base64Url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

/**
 * Obtains and reuses an AVS sandbox OAuth token using Yoti's PS384
 * private-key JWT client assertion flow. Keep the private key server-side.
 */
export async function createYotiSandboxAccessToken(
  config: YotiSandboxOAuthConfig,
  fetcher: typeof fetch = fetch,
  now = Date.now()
): Promise<string> {
  if (!/^[a-zA-Z0-9_-]{14,40}$/.test(config.sdkId) || !config.privateKeyPem.trim()) {
    throw new Error("YOTI_OAUTH_CONFIGURATION_INVALID");
  }

  const cacheKey = `${config.sdkId}:${createHash("sha256").update(config.privateKeyPem).digest("hex")}`;
  const cached = yotiTokenCache.get(cacheKey);
  if (cached && cached.expiresAt - now > 60_000) return cached.accessToken;

  const issuedAt = Math.floor(now / 1000);
  const assertionHeader = base64Url(JSON.stringify({ alg: "PS384", typ: "JWT" }));
  const assertionPayload = base64Url(JSON.stringify({
    iss: `sdk:${config.sdkId}`,
    sub: `sdk:${config.sdkId}`,
    aud: YOTI_AUTH_URL,
    jti: randomUUID(),
    exp: issuedAt + 30 * 60,
    iat: issuedAt
  }));
  const signingInput = `${assertionHeader}.${assertionPayload}`;
  let assertionSignature: Buffer;
  try {
    assertionSignature = cryptoSign("sha384", Buffer.from(signingInput), {
      key: config.privateKeyPem,
      padding: constants.RSA_PKCS1_PSS_PADDING,
      saltLength: 48
    });
  } catch {
    throw new Error("YOTI_OAUTH_PRIVATE_KEY_INVALID");
  }
  const clientAssertion = `${signingInput}.${assertionSignature.toString("base64url")}`;
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    scope: "avs:sessions:create",
    client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
    client_assertion: clientAssertion,
    comment: "openxxx-avs-sandbox"
  });

  const response = await fetcher(YOTI_AUTH_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) throw new Error("YOTI_OAUTH_TOKEN_REQUEST_FAILED");
  const payload = await response.json() as Record<string, unknown>;
  if (typeof payload.access_token !== "string" || !payload.access_token ||
      typeof payload.expires_in !== "number" || !Number.isFinite(payload.expires_in) ||
      payload.expires_in < 120) {
    throw new Error("YOTI_OAUTH_TOKEN_RESPONSE_INVALID");
  }

  yotiTokenCache.set(cacheKey, {
    accessToken: payload.access_token,
    expiresAt: now + payload.expires_in * 1000
  });
  return payload.access_token;
}

/** Creates a sandbox session using the cached/reused Central Auth OAuth token. */
export async function createYotiSandboxAgeSession(
  config: Omit<YotiAgeSessionConfig, "apiToken" | "environment"> & YotiSandboxOAuthConfig,
  referenceId: string,
  fetcher: typeof fetch = fetch
): Promise<YotiAgeSession> {
  const apiToken = await createYotiSandboxAccessToken(config, fetcher);
  return createYotiAgeSession({
    apiToken,
    sdkId: config.sdkId,
    notificationUrl: config.notificationUrl,
    environment: "sandbox",
    ...(config.ttlSeconds !== undefined ? { ttlSeconds: config.ttlSeconds } : {})
  }, referenceId, fetcher);
}
