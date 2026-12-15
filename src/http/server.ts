import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { pipeline, Transform } from "node:stream";
import { createServerAuthorizationRepository } from "../adapters/supabase/authorization-repository.js";
import { createServerProviderEventRepository } from "../adapters/supabase/provider-event-repository.js";
import { SupabaseRestClient } from "../adapters/supabase/rest-client.js";
import { SupabaseSourceRepository } from "../adapters/supabase/source-repository.js";
import { createServerManagedMediaRepository } from "../adapters/supabase/managed-media-repository.js";
import { createServerYotiSessionRepository } from "../adapters/supabase/yoti-session-repository.js";
import type { R2PresignedDeliveryAdapter } from "../adapters/storage/r2-presigned-delivery.js";
import type { R2HlsGateway } from "../adapters/storage/r2-hls-gateway.js";
import { SupabaseViewerIdentityAdapter } from "../adapters/supabase/viewer-identity.js";
import {
  normalizeAgeAssuranceEvent, normalizeEntitlementEvent, verifyProviderSignature
} from "../adapters/providers/signed-webhook.js";
import { createYotiAgeSession } from "../adapters/providers/yoti-session.js";
import type { MuxPlaybackSigner } from "../adapters/providers/mux-playback-signer.js";
import { normalizeYotiNotification, verifyYotiNotification } from "../adapters/providers/yoti-age-assurance.js";
import type { Rights } from "../domain/types.js";
import { CatalogAggregator } from "../services/catalog-aggregator.js";
import { DirectStreamingResolver, validateProviderUrl } from "../services/direct-resolver.js";
import { SourceRegistry } from "../services/source-registry.js";
import { PlaybackPolicy } from "../security/playback-policy.js";

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

async function readBody(req: IncomingMessage, maxBytes = 16_384): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) throw new Error("REQUEST_BODY_TOO_LARGE");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parseJson(raw: string): unknown {
  try { return JSON.parse(raw) as unknown; } catch { throw new Error("INVALID_JSON"); }
}

export interface SupabaseRuntimeConfig {
  url: string;
  publishableKey: string;
  serviceRoleKey?: string;
}

export interface ProviderWebhookRuntimeConfig {
  ageAssuranceSecret?: string;
  entitlementSecret?: string;
  ageAssuranceProvider?: string;
  entitlementIssuer?: string;
  yotiApiToken?: string;
  yotiGetAccessToken?: () => Promise<string>;
  yotiSdkId?: string;
  yotiPublicKeyPem?: string;
  yotiNotificationUrl?: string;
  yotiEnvironment?: "production" | "sandbox";
  ageAssuranceValidityDays?: number;
  trustCloudflareCountryHeader?: boolean;
  yotiOAuthDiagnosticToken?: string;
}

export function createApp(
  registry: SourceRegistry,
  allowlist: string[],
  supabase?: SupabaseRuntimeConfig,
  providerConfig: ProviderWebhookRuntimeConfig = {},
  delivery?: R2PresignedDeliveryAdapter,
  hlsDelivery?: R2HlsGateway,
  muxSigner?: MuxPlaybackSigner,
  playbackCorsOrigins: string[] = []
) {
  const catalog = new CatalogAggregator(registry);

  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "GET" && url.pathname === "/health") {
      return json(res, 200, { status: "ok", service: "openxxx", stage: "provider-adapter-integration" });
    }

    // Temporary sandbox-only diagnostic: verifies OAuth token acquisition without creating an age-assurance session.
    if (req.method === "POST" && url.pathname === "/internal/yoti/oauth-check") {
      const expected = providerConfig.yotiOAuthDiagnosticToken;
      const suppliedHeader = req.headers.authorization;
      const supplied = typeof suppliedHeader === "string" && suppliedHeader.startsWith("Bearer ")
        ? suppliedHeader.slice(7)
        : "";
      if (!expected) return json(res, 404, { error: "NOT_FOUND" });
      const expectedBytes = Buffer.from(expected);
      const suppliedBytes = Buffer.from(supplied);
      if (expectedBytes.length !== suppliedBytes.length || !timingSafeEqual(expectedBytes, suppliedBytes)) {
        return json(res, 401, { error: "DIAGNOSTIC_AUTHENTICATION_REQUIRED" });
      }
      if (providerConfig.yotiEnvironment !== "sandbox" || !providerConfig.yotiGetAccessToken || !providerConfig.yotiSdkId) {
        return json(res, 503, { ok: false, error: "YOTI_SANDBOX_OAUTH_NOT_CONFIGURED" });
      }
      try {
        await providerConfig.yotiGetAccessToken();
        return json(res, 200, { ok: true, provider: "yoti", environment: "sandbox", check: "oauth_token_acquired" });
      } catch {
        return json(res, 502, { ok: false, error: "YOTI_OAUTH_CHECK_FAILED" });
      }
    }

    if (req.method === "POST" && url.pathname === "/v1/age-assurance/session") {
      if (!supabase?.url || !supabase.publishableKey || !supabase.serviceRoleKey ||
          (!providerConfig.yotiApiToken && !providerConfig.yotiGetAccessToken) || !providerConfig.yotiSdkId || !providerConfig.yotiNotificationUrl ||
          providerConfig.trustCloudflareCountryHeader !== true) {
        return json(res, 503, { error: "YOTI_AGE_ASSURANCE_NOT_CONFIGURED" });
      }
      try {
        const identity = await new SupabaseViewerIdentityAdapter(supabase.url, supabase.publishableKey)
          .authenticate(req.headers.authorization);
        if (!identity) return json(res, 401, { error: "AUTHENTICATION_REQUIRED" });
        const countryHeader = req.headers["cf-ipcountry"];
        const countryCode = typeof countryHeader === "string" ? countryHeader.toUpperCase() : "";
        if (!/^[A-Z]{2}$/.test(countryCode) || countryCode === "XX") {
          return json(res, 403, { error: "TRUSTED_COUNTRY_UNAVAILABLE" });
        }
        const referenceId = randomUUID();
        const yotiSession = await createYotiAgeSession({
          ...(providerConfig.yotiApiToken ? { apiToken: providerConfig.yotiApiToken } : {}),
          ...(providerConfig.yotiGetAccessToken ? { getAccessToken: providerConfig.yotiGetAccessToken } : {}),
          sdkId: providerConfig.yotiSdkId,
          notificationUrl: providerConfig.yotiNotificationUrl,
          environment: providerConfig.yotiEnvironment ?? "production"
        }, referenceId);
        await createServerYotiSessionRepository(
          supabase.url, supabase.publishableKey, supabase.serviceRoleKey
        ).create({
          providerSessionId: yotiSession.sessionId,
          referenceId,
          viewerId: identity.id,
          countryCode,
          providerExpiresAt: yotiSession.expiresAt
        });
        return json(res, 201, {
          provider: "yoti",
          sessionId: yotiSession.sessionId,
          verificationUrl: yotiSession.userUrl,
          expiresAt: yotiSession.expiresAt
        });
      } catch {
        return json(res, 503, { error: "YOTI_SESSION_CREATE_UNAVAILABLE" });
      }
    }

    if (req.method === "POST" && url.pathname === "/v1/webhooks/yoti-age-assurance") {
      if (!supabase?.url || !supabase.publishableKey || !supabase.serviceRoleKey ||
          !providerConfig.yotiPublicKeyPem || !providerConfig.ageAssuranceValidityDays) {
        return json(res, 503, { error: "YOTI_WEBHOOK_NOT_CONFIGURED" });
      }
      try {
        const raw = await readBody(req);
        const payload = parseJson(raw);
        if (!verifyYotiNotification(payload, providerConfig.yotiPublicKeyPem)) {
          return json(res, 401, { error: "YOTI_SIGNATURE_INVALID" });
        }
        const notification = payload;
        const sessions = createServerYotiSessionRepository(
          supabase.url, supabase.publishableKey, supabase.serviceRoleKey
        );
        const session = await sessions.findPending(notification.session_key, notification.reference_id);
        if (!session) return json(res, 200, { accepted: true, ignored: true });
        if (notification.sequence_number <= session.sequenceNumber) {
          return json(res, 200, { accepted: true, duplicate: true });
        }
        const event = normalizeYotiNotification(notification, {
          providerSessionId: session.providerSessionId,
          referenceId: session.referenceId,
          viewerId: session.viewerId,
          countryCode: session.countryCode,
          verificationType: "OVER",
          threshold: 18,
          providerExpiresAt: session.providerExpiresAt
        }, providerConfig.ageAssuranceValidityDays);
        if (!event) return json(res, 400, { error: "YOTI_NOTIFICATION_INVALID" });
        const events = createServerProviderEventRepository(
          supabase.url, supabase.publishableKey, supabase.serviceRoleKey,
          { ageProvider: "yoti", entitlementIssuer: providerConfig.entitlementIssuer ?? "openxxx-entitlements" }
        );
        const result = await events.saveAgeAssurance(event, raw);
        await sessions.advance({
          ...session,
          status: event.status,
          sequenceNumber: notification.sequence_number
        });
        return json(res, 200, { accepted: true, result });
      } catch (error) {
        if (error instanceof Error && error.message === "REQUEST_BODY_TOO_LARGE") return json(res, 413, { error: "REQUEST_BODY_TOO_LARGE" });
        if (error instanceof Error && error.message === "INVALID_JSON") return json(res, 400, { error: "INVALID_JSON" });
        return json(res, 503, { error: "YOTI_WEBHOOK_PROCESSING_UNAVAILABLE" });
      }
    }

    if (req.method === "POST" && (url.pathname === "/v1/webhooks/age-assurance" || url.pathname === "/v1/webhooks/entitlements")) {
      if (!supabase?.url || !supabase.publishableKey || !supabase.serviceRoleKey) {
        return json(res, 503, { error: "PROVIDER_ADAPTER_NOT_CONFIGURED" });
      }
      const isAge = url.pathname.endsWith("age-assurance");
      const secret = isAge ? providerConfig.ageAssuranceSecret : providerConfig.entitlementSecret;
      const provider = isAge ? providerConfig.ageAssuranceProvider : providerConfig.entitlementIssuer;
      if (!secret || !provider) return json(res, 503, { error: "PROVIDER_ADAPTER_NOT_CONFIGURED" });

      try {
        const raw = await readBody(req);
        const eventId = req.headers["x-provider-event-id"];
        const timestamp = req.headers["x-provider-timestamp"];
        const signature = req.headers["x-provider-signature"];
        const headerValue = (value: string | string[] | undefined) => typeof value === "string" ? value : null;
        const id = headerValue(eventId);
        if (!verifyProviderSignature(raw, id, headerValue(timestamp), headerValue(signature), secret)) {
          return json(res, 401, { error: "PROVIDER_SIGNATURE_INVALID" });
        }
        const payload = parseJson(raw);
        const events = createServerProviderEventRepository(
          supabase.url, supabase.publishableKey, supabase.serviceRoleKey,
          { ageProvider: providerConfig.ageAssuranceProvider ?? "unconfigured", entitlementIssuer: providerConfig.entitlementIssuer ?? "unconfigured" }
        );
        if (isAge) {
          const event = normalizeAgeAssuranceEvent(payload, id!);
          if (!event) return json(res, 400, { error: "AGE_EVENT_INVALID" });
          const result = await events.saveAgeAssurance(event, raw);
          return json(res, 202, { accepted: true, result });
        }
        const event = normalizeEntitlementEvent(payload, id!);
        if (!event) return json(res, 400, { error: "ENTITLEMENT_EVENT_INVALID" });
        const result = await events.saveEntitlement(event, raw);
        return json(res, 202, { accepted: true, result });
      } catch (error) {
        if (error instanceof Error && error.message === "REQUEST_BODY_TOO_LARGE") return json(res, 413, { error: "REQUEST_BODY_TOO_LARGE" });
        if (error instanceof Error && error.message === "INVALID_JSON") return json(res, 400, { error: "INVALID_JSON" });
        return json(res, 503, { error: "PROVIDER_EVENT_PROCESSING_UNAVAILABLE" });
      }
    }

    if (req.method === "GET" && url.pathname.startsWith("/v1/supabase/catalog/")) {
      if (!supabase?.url || !supabase.publishableKey) return json(res, 503, { error: "SUPABASE_NOT_CONFIGURED" });
      const externalVideoId = decodeURIComponent(url.pathname.slice("/v1/supabase/catalog/".length));
      if (!externalVideoId || externalVideoId.length > 256) return json(res, 400, { error: "INVALID_VIDEO_ID" });
      try {
        const identity = await new SupabaseViewerIdentityAdapter(supabase.url, supabase.publishableKey)
          .authenticate(req.headers.authorization);
        if (!identity) return json(res, 401, { error: "AUTHENTICATION_REQUIRED" });
        const client = new SupabaseRestClient(supabase.url, supabase.publishableKey, identity.accessToken);
        const sources = await new SupabaseSourceRepository(client).listApprovedStreamSources(externalVideoId);
        if (sources.length === 0) return json(res, 404, { error: "NOT_FOUND" });
        return json(res, 200, {
          id: externalVideoId, title: externalVideoId,
          sourceIds: sources.map((source) => source.id), visibility: "published"
        });
      } catch {
        return json(res, 503, { error: "CATALOG_PROVIDER_UNAVAILABLE" });
      }
    }

    if (req.method === "GET" && url.pathname.startsWith("/v1/catalog/")) {
      const id = decodeURIComponent(url.pathname.slice("/v1/catalog/".length));
      const item = catalog.getPublished(id);
      return item ? json(res, 200, item) : json(res, 404, { error: "NOT_FOUND" });
    }

    if (req.method === "OPTIONS" && url.pathname.startsWith("/v1/managed/hls/")) {
      const origin = typeof req.headers.origin === "string" ? req.headers.origin : "";
      if (!origin || !playbackCorsOrigins.includes(origin)) {
        return json(res, 403, { error: "PLAYBACK_ORIGIN_NOT_ALLOWED" });
      }
      res.writeHead(204, {
        "access-control-allow-origin": origin,
        "access-control-allow-methods": "GET, OPTIONS",
        "access-control-allow-headers": "Range, If-Range",
        "access-control-expose-headers": "Accept-Ranges, Content-Length, Content-Range, ETag",
        "access-control-max-age": "600",
        "vary": "Origin",
        "cache-control": "no-store"
      });
      return res.end();
    }

    if (req.method === "GET" && url.pathname.startsWith("/v1/managed/hls/")) {
      if (!hlsDelivery) return json(res, 503, { error: "R2_HLS_DELIVERY_NOT_CONFIGURED" });
      const token = url.pathname.slice("/v1/managed/hls/".length);
      if (!token || token.length > 4096) return json(res, 400, { error: "HLS_TOKEN_INVALID" });
      const origin = typeof req.headers.origin === "string" ? req.headers.origin : "";
      if (origin && !playbackCorsOrigins.includes(origin)) return json(res, 403, { error: "PLAYBACK_ORIGIN_NOT_ALLOWED" });
      const corsHeaders = origin ? {
        "access-control-allow-origin": origin,
        "access-control-expose-headers": "Accept-Ranges, Content-Length, Content-Range, ETag",
        "vary": "Origin"
      } : {};
      try {
        const range = typeof req.headers.range === "string" ? req.headers.range : undefined;
        const object = await hlsDelivery.getObject(token, range);
        if (object.manifest !== undefined) {
          res.writeHead(200, {
            "content-type": object.contentType,
            "cache-control": "private, no-store",
            "x-content-type-options": "nosniff",
            ...corsHeaders
          });
          return res.end(object.manifest);
        }
        const status = object.contentRange ? 206 : 200;
        res.writeHead(status, {
          "content-type": object.contentType,
          "cache-control": "private, no-store",
          "accept-ranges": "bytes",
          "x-content-type-options": "nosniff",
          ...(object.contentLength !== undefined ? { "content-length": object.contentLength } : {}),
          ...(object.contentRange ? { "content-range": object.contentRange } : {}),
          ...(object.etag ? { etag: object.etag } : {}),
          ...corsHeaders
        });
        if (!object.body) return res.end();
        if (object.body instanceof Uint8Array) return res.end(Buffer.from(object.body));
        const body = object.body;
        const trackProgress = new Transform({
          transform(chunk, _encoding, callback) {
            timer.refresh();
            callback(null, chunk);
          }
        });
        const timer = setTimeout(() => trackProgress.destroy(new Error("HLS_BODY_READ_TIMEOUT")), 15_000).unref();
        pipeline(body, trackProgress, res, () => clearTimeout(timer));
        return;
      } catch (error) {
        if (error instanceof Error && /HLS_TOKEN|HLS_REFERENCE|HLS_OBJECT_KEY/.test(error.message)) {
          return json(res, 403, { error: "HLS_TOKEN_INVALID_OR_EXPIRED" });
        }
        return json(res, 503, { error: "HLS_OBJECT_UNAVAILABLE" });
      }
    }

    if (req.method === "POST" && url.pathname === "/v1/playback") {
      if (!supabase?.url || !supabase.publishableKey || !supabase.serviceRoleKey) {
        return json(res, 503, { error: "PLAYBACK_GUARD_NOT_CONFIGURED" });
      }
      try {
        const body = parseJson(await readBody(req, 4_096)) as Record<string, unknown>;
        if (!body || typeof body.videoId !== "string" || !body.videoId.trim() || body.videoId.length > 256) {
          return json(res, 400, { error: "INVALID_VIDEO_ID" });
        }
        const identity = await new SupabaseViewerIdentityAdapter(supabase.url, supabase.publishableKey)
          .authenticate(req.headers.authorization);
        if (!identity) return json(res, 401, { error: "AUTHENTICATION_REQUIRED" });
        const viewerClient = new SupabaseRestClient(supabase.url, supabase.publishableKey, identity.accessToken);
        const sources = await new SupabaseSourceRepository(viewerClient).listApprovedStreamSources(body.videoId);
        if (sources.length === 0) return json(res, 404, { error: "NO_APPROVED_SOURCE" });
        const source = sources[0]!;
        const authorization = createServerAuthorizationRepository(
          supabase.url, supabase.publishableKey, supabase.serviceRoleKey
        );
        const snapshot = await authorization.getSnapshot(identity.id, body.videoId, source.id);
        const policy = new PlaybackPolicy(
          { async isAssured() { return snapshot.ageAssured; } },
          { async canWatch() { return snapshot.entitled; } },
          { async getTerritory() { return snapshot.territory; } }
        );
        const viewer = await policy.buildViewerContext({ id: identity.id }, body.videoId);
        const rights: Rights = {
          canStream: snapshot.sourceRights.canStream,
          canDownload: snapshot.sourceRights.canDownload,
          canStore: snapshot.sourceRights.canStore,
          reviewedAt: null,
          territoryAllowlist: snapshot.sourceRights.territoryAllowlist,
          status: snapshot.sourceRights.approved ? "approved" : "pending"
        };
        const decision = policy.authorize(viewer, rights);
        if (!decision.allowed) return json(res, 403, { error: decision.reason ?? "PLAYBACK_DENIED" });
        const deliveryMode = body.deliveryMode ?? "direct";
        if (deliveryMode !== "direct" && deliveryMode !== "managed") {
          return json(res, 400, { error: "INVALID_DELIVERY_MODE" });
        }
        if (deliveryMode === "direct") {
          const providerUrl = validateProviderUrl(source.url, allowlist);
          if (providerUrl.hostname === "stream.mux.com" && muxSigner) {
            const signed = muxSigner.signPlaybackUrl(providerUrl.toString());
            return json(res, 200, {
              mode: "direct",
              videoId: body.videoId,
              sourceId: source.id,
              provider: signed.provider,
              protocol: "hls",
              playbackUrl: signed.url,
              expiresAt: signed.expiresAt
            });
          }
          return json(res, 503, { error: "DIRECT_SIGNED_DELIVERY_NOT_CONFIGURED" });
        }
        if (!snapshot.sourceRights.canStore) {
          return json(res, 403, { error: "MANAGED_STORAGE_RIGHTS_DENIED" });
        }
        const managedMedia = await createServerManagedMediaRepository(
          supabase.url, supabase.publishableKey, supabase.serviceRoleKey
        ).getReadyObject(source.id);
        if (!managedMedia) return json(res, 503, { error: "MANAGED_MEDIA_NOT_READY" });
        if (managedMedia.protocol === "hls") {
          if (!hlsDelivery) return json(res, 503, { error: "R2_HLS_DELIVERY_NOT_CONFIGURED" });
          const signed = hlsDelivery.createManifestUrl(managedMedia.objectKey, identity.id);
          return json(res, 200, {
            mode: "managed",
            videoId: body.videoId,
            sourceId: source.id,
            protocol: "hls",
            playbackUrl: signed.url,
            expiresAt: signed.expiresAt
          });
        }
        if (!delivery) return json(res, 503, { error: "R2_DELIVERY_NOT_CONFIGURED" });
        const signed = await delivery.createPlaybackUrl({
          objectKey: managedMedia.objectKey,
          protocol: managedMedia.protocol,
          contentType: managedMedia.contentType
        });
        return json(res, 200, {
          mode: "managed",
          videoId: body.videoId,
          sourceId: source.id,
          protocol: signed.protocol,
          playbackUrl: signed.url,
          expiresAt: signed.expiresAt
        });
      } catch (error) {
        if (error instanceof Error && error.message === "REQUEST_BODY_TOO_LARGE") return json(res, 413, { error: "REQUEST_BODY_TOO_LARGE" });
        if (error instanceof Error && error.message === "INVALID_JSON") return json(res, 400, { error: "INVALID_JSON" });
        return json(res, 503, { error: "PLAYBACK_AUTHORIZATION_UNAVAILABLE" });
      }
    }
    return json(res, 404, { error: "NOT_FOUND" });
  });
}

export { DirectStreamingResolver };
