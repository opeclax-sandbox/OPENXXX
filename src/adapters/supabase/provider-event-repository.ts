import { createHash } from "node:crypto";
import type { AgeAssuranceEvent, EntitlementEvent } from "../providers/signed-webhook.js";
import { SupabaseRestClient } from "./rest-client.js";

type SaveResult = "saved" | "stale" | "duplicate";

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

  async saveAgeAssurance(event: AgeAssuranceEvent, rawBody: string): Promise<SaveResult> {
    return this.save(this.ageProvider, "age_assurance", event, rawBody, {
      viewer_id: event.viewerId,
      status: event.status,
      proof_reference_hash: event.proofReference ? sha256(event.proofReference) : null,
      country_code: event.countryCode,
      verified_at: event.verifiedAt,
      expires_at: event.expiresAt,
      revoked_at: event.revokedAt
    });
  }

  async saveEntitlement(event: EntitlementEvent, rawBody: string): Promise<SaveResult> {
    return this.save(this.entitlementIssuer, "entitlement", event, rawBody, {
      viewer_id: event.viewerId,
      content_id: event.contentId,
      entitlement_code: event.entitlementCode,
      status: event.status,
      external_reference_hash: event.externalReference ? sha256(event.externalReference) : null,
      starts_at: event.startsAt,
      ends_at: event.endsAt
    });
  }

  private async save(
    provider: string,
    eventType: "age_assurance" | "entitlement",
    event: AgeAssuranceEvent | EntitlementEvent,
    rawBody: string,
    state: Record<string, unknown>
  ): Promise<SaveResult> {
    const result = await this.admin.rpc("save_provider_webhook_event", {
      p_provider: provider,
      p_event_id: event.eventId,
      p_event_type: eventType,
      p_payload_hash: sha256(rawBody),
      p_occurred_at: event.occurredAt,
      p_state: state
    });
    if (result === "reused") throw new Error("PROVIDER_EVENT_ID_REUSED");
    if (result === "saved" || result === "stale" || result === "duplicate") return result;
    throw new Error("Unexpected provider event write response");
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
