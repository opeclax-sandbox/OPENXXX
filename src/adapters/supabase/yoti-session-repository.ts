import { SupabaseRestClient } from "./rest-client.js";

export interface YotiSessionRecord {
  providerSessionId: string;
  referenceId: string;
  viewerId: string;
  countryCode: string;
  status: "pending" | "verified" | "expired" | "revoked" | "rejected";
  sequenceNumber: number;
  providerExpiresAt: string;
}

interface YotiSessionRow {
  provider_session_id: string;
  reference_id: string;
  viewer_id: string;
  country_code: string;
  status: YotiSessionRecord["status"];
  sequence_number: number;
  provider_expires_at: string;
}

export class SupabaseYotiSessionRepository {
  constructor(private readonly admin: SupabaseRestClient) {}

  async create(record: Omit<YotiSessionRecord, "status" | "sequenceNumber">): Promise<void> {
    await this.admin.insert("age_assurance_sessions", {
      provider: "yoti",
      provider_session_id: record.providerSessionId,
      reference_id: record.referenceId,
      viewer_id: record.viewerId,
      country_code: record.countryCode,
      status: "pending",
      sequence_number: 0,
      provider_expires_at: record.providerExpiresAt
    });
  }

  async findPending(providerSessionId: string, referenceId: string): Promise<YotiSessionRecord | null> {
    const rows = await this.admin.select<YotiSessionRow>("age_assurance_sessions", {
      select: "provider_session_id,reference_id,viewer_id,country_code,status,sequence_number,provider_expires_at",
      provider: "eq.yoti",
      provider_session_id: `eq.${providerSessionId}`,
      reference_id: `eq.${referenceId}`,
      status: "eq.pending",
      provider_expires_at: `gt.${new Date().toISOString()}`,
      limit: "1"
    });
    const row = rows[0];
    if (!row) return null;
    return {
      providerSessionId: row.provider_session_id,
      referenceId: row.reference_id,
      viewerId: row.viewer_id,
      countryCode: row.country_code,
      status: row.status,
      sequenceNumber: row.sequence_number,
      providerExpiresAt: row.provider_expires_at
    };
  }

  async advance(record: YotiSessionRecord): Promise<void> {
    await this.admin.upsert("age_assurance_sessions", {
      provider: "yoti",
      provider_session_id: record.providerSessionId,
      reference_id: record.referenceId,
      viewer_id: record.viewerId,
      country_code: record.countryCode,
      status: record.status,
      sequence_number: record.sequenceNumber,
      provider_expires_at: record.providerExpiresAt,
      updated_at: new Date().toISOString()
    }, "provider_session_id");
  }
}

export function createServerYotiSessionRepository(
  url: string,
  publishableKey: string,
  serviceRoleKey: string,
  fetcher: typeof fetch = fetch
): SupabaseYotiSessionRepository {
  if (!serviceRoleKey.trim()) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required on the server");
  return new SupabaseYotiSessionRepository(new SupabaseRestClient(url, publishableKey, serviceRoleKey, fetcher));
}
