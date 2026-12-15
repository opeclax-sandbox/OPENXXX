import { createHash } from "node:crypto";
import type { AgeAssuranceEvent, EntitlementEvent } from "../providers/signed-webhook.js";
import { SupabaseRestClient } from "./rest-client.js";

interface TimestampRow { updated_at: string; }

export interface ProviderWebhookConfig {
  ageProvider: string;
  entitlementIssuer: string;
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function providerName(value: string): string {
  const normalized = value.trim();
  if (!/^[a-zA-Z0-9._-]{2,80}$/.test(normalized)) throw new Error("Invalid provider identifier");
  return normalized;
}

/** Server-only writer. The service-role token must never leave the server. */
export class SupabaseProviderEventRepository {
  private readonly ageProvider: string;
  private readonly entitlementIssuer: string;

  constructor(private readonly admin: SupabaseRestClient, config: ProviderWebhookConfig) {
    this.ageProvider = providerName(config.ageProvider);
    this.entitlementIssuer = providerName(config.entitlementIssuer);
  }

  async saveAgeAssurance(event: AgeAssuranceEvent, rawBody: string): Promise<"saved" | "stale" | "duplicate"> {
    if (await this.isDuplicate(this.ageProvider, event.eventId, rawBody)) return "duplicate";
    const current = await this.admin.select<TimestampRow>("viewer_age_assurance", {
      select: "updated_at", viewer_id: `eq.${event.viewerId}`, provider: `eq.${this.ageProvider}`, limit: "1"
    });
    if (current[0] && Date.parse(current[0].updated_at) > Date.parse(event.occurredAt)) return "stale";

    await this.admin.upsert("viewer_age_assurance", {
      viewer_id: event.viewerId,
      provider: this.ageProvider,
      status: event.status,
      proof_reference_hash: event.proofReference ? sha256(event.proofReference) : null,
      country_code: event.countryCode,
      verified_at: event.verifiedAt,
      expires_at: event.expiresAt,
      revoked_at: event.revokedAt,
      updated_at: event.occurredAt
    }, "viewer_id,provider");

    await this.recordEvent(this.ageProvider, event.eventId, "age_assurance", event.occurredAt, rawBody);
    return "saved";
  }

  async saveEntitlement(event: EntitlementEvent, rawBody: string): Promise<"saved" | "stale" | "duplicate"> {
    if (await this.isDuplicate(this.entitlementIssuer, event.eventId, rawBody)) return "duplicate";
    const current = await this.admin.select<TimestampRow>("viewer_entitlements", {
      select: "updated_at",
      viewer_id: `eq.${event.viewerId}`,
      content_id: `eq.${event.contentId}`,
      entitlement_code: `eq.${event.entitlementCode}`,
      issuer: `eq.${this.entitlementIssuer}`,
      limit: "1"
    });
    if (current[0] && Date.parse(current[0].updated_at) > Date.parse(event.occurredAt)) return "stale";

    await this.admin.upsert("viewer_entitlements", {
      viewer_id: event.viewerId,
      content_id: event.contentId,
      entitlement_code: event.entitlementCode,
      status: event.status,
      issuer: this.entitlementIssuer,
      external_reference_hash: event.externalReference ? sha256(event.externalReference) : null,
      starts_at: event.startsAt,
      ends_at: event.endsAt,
      updated_at: event.occurredAt
    }, "viewer_id,content_id,entitlement_code,issuer");

    await this.recordEvent(this.entitlementIssuer, event.eventId, "entitlement", event.occurredAt, rawBody);
    return "saved";
  }

  private async isDuplicate(provider: string, eventId: string, rawBody: string): Promise<boolean> {
    const existing = await this.admin.select<{ payload_hash: string }>("provider_webhook_events", {
      select: "payload_hash", provider: `eq.${provider}`, event_id: `eq.${eventId}`, limit: "1"
    });
    if (!existing[0]) return false;
    if (existing[0].payload_hash !== sha256(rawBody)) throw new Error("PROVIDER_EVENT_ID_REUSED");
    return true;
  }

  private async recordEvent(provider: string, eventId: string, eventType: string, occurredAt: string, rawBody: string): Promise<void> {
    await this.admin.insert("provider_webhook_events", {
      provider,
      event_id: eventId,
      event_type: eventType,
      payload_hash: sha256(rawBody),
      occurred_at: occurredAt
    }, true);
  }
}

export function createServerProviderEventRepository(
  url: string,
  publishableKey: string,
  serviceRoleKey: string,
  config: ProviderWebhookConfig,
  fetcher: typeof fetch = fetch
): SupabaseProviderEventRepository {
  if (!serviceRoleKey.trim()) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required on the server");
  return new SupabaseProviderEventRepository(
    new SupabaseRestClient(url, publishableKey, serviceRoleKey, fetcher),
    config
  );
}
