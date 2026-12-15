import { readFileSync } from "node:fs";
import { createApp } from "./http/server.js";
import { SourceRegistry } from "./services/source-registry.js";
import { createR2PresignedDeliveryAdapter } from "./adapters/storage/r2-presigned-delivery.js";
import { createR2HlsGateway } from "./adapters/storage/r2-hls-gateway.js";
import { MuxPlaybackSigner } from "./adapters/providers/mux-playback-signer.js";
import { YotiOAuthTokenProvider } from "./adapters/providers/yoti-oauth-token.js";

const registry = new SourceRegistry();
// No real media URLs or providers are registered in the public starter repository.
const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 8787);
const allowlist = (process.env.PROVIDER_HOST_ALLOWLIST ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const supabaseUrl = process.env.SUPABASE_URL;
const supabasePublishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabase = supabaseUrl && supabasePublishableKey
  ? { url: supabaseUrl, publishableKey: supabasePublishableKey, ...(serviceRoleKey ? { serviceRoleKey } : {}) }
  : undefined;

// Prefer Yoti documented key inputs: inline PEM (YOTI_KEY) or a mounted PEM file.
// Keep YOTI_PRIVATE_KEY_PEM as a backwards-compatible alias for existing deployments.
let yotiPrivateKeyPem = process.env.YOTI_KEY?.trim() || process.env.YOTI_PRIVATE_KEY_PEM;
if (!yotiPrivateKeyPem && process.env.YOTI_KEY_FILE_PATH) {
  try {
    yotiPrivateKeyPem = readFileSync(process.env.YOTI_KEY_FILE_PATH, "utf8");
  } catch {
    // Yoti is optional for application startup; missing sandbox credentials must not take down login or public routes.
    process.stderr.write("YOTI_CONFIGURATION status=private_key_file_unavailable\\n");
  }
}
const yotiSdkId = process.env.YOTI_SDK_ID;
const yotiOAuth = yotiPrivateKeyPem && yotiSdkId
  ? new YotiOAuthTokenProvider({ sdkId: yotiSdkId, privateKeyPem: yotiPrivateKeyPem.replace(/\\n/g, "\n") })
  : undefined;

const providerConfig = {
  ...(process.env.AGE_ASSURANCE_WEBHOOK_SECRET ? { ageAssuranceSecret: process.env.AGE_ASSURANCE_WEBHOOK_SECRET } : {}),
  ...(process.env.ENTITLEMENT_WEBHOOK_SECRET ? { entitlementSecret: process.env.ENTITLEMENT_WEBHOOK_SECRET } : {}),
  ...(process.env.AGE_ASSURANCE_PROVIDER ? { ageAssuranceProvider: process.env.AGE_ASSURANCE_PROVIDER } : {}),
  ...(process.env.ENTITLEMENT_ISSUER ? { entitlementIssuer: process.env.ENTITLEMENT_ISSUER } : {}),
  ...(process.env.YOTI_API_TOKEN ? { yotiApiToken: process.env.YOTI_API_TOKEN } : {}),
  ...(yotiSdkId ? { yotiSdkId } : {}),
  ...(yotiOAuth ? { yotiGetAccessToken: () => yotiOAuth.getAccessToken() } : {}),
  ...(process.env.YOTI_ENVIRONMENT === "sandbox" ? { yotiEnvironment: "sandbox" as const } : {}),
  ...(process.env.YOTI_AGE_ASSURANCE_PUBLIC_KEY_PEM ? { yotiPublicKeyPem: process.env.YOTI_AGE_ASSURANCE_PUBLIC_KEY_PEM.replace(/\\n/g, "\n") } : {}),
  ...(process.env.YOTI_NOTIFICATION_URL ? { yotiNotificationUrl: process.env.YOTI_NOTIFICATION_URL } : {}),
  ...(process.env.AGE_ASSURANCE_VALIDITY_DAYS ? { ageAssuranceValidityDays: Number(process.env.AGE_ASSURANCE_VALIDITY_DAYS) } : {}),
  ...(process.env.TRUST_CLOUDFLARE_COUNTRY_HEADER === "true" ? { trustCloudflareCountryHeader: true } : {}),
};

const r2AccountId = process.env.R2_ACCOUNT_ID;
const r2Bucket = process.env.R2_BUCKET;
const r2AccessKeyId = process.env.R2_ACCESS_KEY_ID;
const r2SecretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
const r2TtlSeconds = process.env.R2_PLAYBACK_TTL_SECONDS ? Number(process.env.R2_PLAYBACK_TTL_SECONDS) : undefined;
const delivery = r2AccountId && r2Bucket && r2AccessKeyId && r2SecretAccessKey
  ? createR2PresignedDeliveryAdapter({
      accountId: r2AccountId,
      bucket: r2Bucket,
      accessKeyId: r2AccessKeyId,
      secretAccessKey: r2SecretAccessKey,
      ...(r2TtlSeconds !== undefined ? { ttlSeconds: r2TtlSeconds } : {})
    })
  : undefined;
const hlsTokenSecret = process.env.R2_HLS_TOKEN_SECRET;
const apiPublicBaseUrl = process.env.API_PUBLIC_BASE_URL;
const hlsTtlSeconds = process.env.R2_HLS_TTL_SECONDS ? Number(process.env.R2_HLS_TTL_SECONDS) : undefined;
const hlsDelivery = r2AccountId && r2Bucket && r2AccessKeyId && r2SecretAccessKey && hlsTokenSecret && apiPublicBaseUrl
  ? createR2HlsGateway({
      accountId: r2AccountId,
      bucket: r2Bucket,
      accessKeyId: r2AccessKeyId,
      secretAccessKey: r2SecretAccessKey,
      tokenSecret: hlsTokenSecret,
      publicBaseUrl: apiPublicBaseUrl,
      ...(hlsTtlSeconds !== undefined ? { ttlSeconds: hlsTtlSeconds } : {})
    })
  : undefined;

const muxKeyId = process.env.MUX_SIGNING_KEY_ID;
const muxPrivateKey = process.env.MUX_PRIVATE_KEY_PEM;
const muxTtlSeconds = process.env.MUX_PLAYBACK_TTL_SECONDS ? Number(process.env.MUX_PLAYBACK_TTL_SECONDS) : undefined;
const muxSigner = muxKeyId && muxPrivateKey
  ? new MuxPlaybackSigner({
      signingKeyId: muxKeyId,
      privateKeyPem: muxPrivateKey.replace(/\\n/g, "\n"),
      ...(muxTtlSeconds !== undefined ? { ttlSeconds: muxTtlSeconds } : {}),
      ...(process.env.MUX_PLAYBACK_RESTRICTION_ID ? { playbackRestrictionId: process.env.MUX_PLAYBACK_RESTRICTION_ID } : {})
    })
  : undefined;

const playbackCorsOrigins = (process.env.PLAYBACK_CORS_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean);

createApp(registry, allowlist, supabase, providerConfig, delivery, hlsDelivery, muxSigner, playbackCorsOrigins).listen(port, host, () => {
  process.stdout.write(`OPENXXX listening on http://${host}:${port}\n`);
  if (process.env.YOTI_OAUTH_DIAGNOSTIC_ONCE === "true") {
    if (process.env.YOTI_ENVIRONMENT !== "sandbox" || !yotiOAuth) {
      process.stderr.write("YOTI_OAUTH_DIAGNOSTIC result=not_configured\n");
    } else {
      void yotiOAuth.getAccessToken().then(() => {
        process.stdout.write("YOTI_OAUTH_DIAGNOSTIC result=oauth_token_acquired environment=sandbox\n");
      }).catch(() => {
        process.stderr.write("YOTI_OAUTH_DIAGNOSTIC result=oauth_token_failed environment=sandbox\n");
      });
    }
  }
});
