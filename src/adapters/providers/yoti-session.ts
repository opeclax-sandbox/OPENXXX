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
