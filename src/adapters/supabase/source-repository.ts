import type { PlaybackProtocol, Rights, Source } from "../../domain/types.js";
import { SupabaseRestClient } from "./rest-client.js";

interface HxxCatalogRow {
  id: string;
  source_id: string;
  external_id: string;
  playback_url: string | null;
  rights_status: "pending_review" | "approved_metadata" | "approved_stream" | "rejected";
  publication_status: string;
  rights_expires_at: string | null;
  reviewed_at: string | null;
  rights_holder: string | null;
  license_reference: string | null;
  rights_evidence_url: string | null;
  performer_age_verified: boolean;
  performer_consent_verified: boolean;
}

function protocolFor(rawUrl: string): PlaybackProtocol | null {
  try {
    const path = new URL(rawUrl).pathname.toLowerCase();
    if (path.endsWith(".m3u8")) return "hls";
    if (path.endsWith(".mp4") || path.endsWith(".webm")) return "mp4";
    return null;
  } catch {
    return null;
  }
}

export class SupabaseSourceRepository {
  constructor(private readonly client: SupabaseRestClient) {}

  async listApprovedStreamSources(externalVideoId?: string): Promise<Source[]> {
    const query: Record<string, string> = {
      select: "id,source_id,external_id,playback_url,rights_status,publication_status,rights_expires_at,reviewed_at,rights_holder,license_reference,rights_evidence_url,performer_age_verified,performer_consent_verified",
      publication_status: "eq.published",
      rights_status: "eq.approved_stream",
      playback_url: "not.is.null",
      order: "source_id.asc"
    };
    if (externalVideoId) query.external_id = `eq.${externalVideoId}`;

    const rows = await this.client.select<HxxCatalogRow>("hxx_source_catalog", query);
    return rows.flatMap((row) => {
      if (!row.playback_url || !row.performer_age_verified || !row.performer_consent_verified ||\n          !row.reviewed_at || !row.rights_holder || !row.license_reference || !row.rights_evidence_url) return [];
      const protocol = protocolFor(row.playback_url);
      if (!protocol) return [];
      const expiresAt = row.rights_expires_at ? Date.parse(row.rights_expires_at) : null;
      if (expiresAt !== null && (!Number.isFinite(expiresAt) || expiresAt <= Date.now())) return [];

      const rights: Rights = {
        canStream: row.rights_status === "approved_stream",
        // The connected schema has no separate download/storage grants.
        // Keep managed ingestion disabled until explicit grants are modeled and reviewed.
        canDownload: false,
        canStore: false,
        reviewedAt: row.reviewed_at,
        territoryAllowlist: [],
        status: row.rights_status === "approved_stream" ? "approved" : "pending",
        evidenceUrl: row.rights_evidence_url,
        rightsHolder: row.rights_holder,
        licenseReference: row.license_reference,
        expiresAt: row.rights_expires_at,
        performerAgeVerified: row.performer_age_verified,
        performerConsentVerified: row.performer_consent_verified
      };
      return [{
        id: row.id,
        providerId: row.source_id,
        canonicalVideoId: row.external_id,
        url: row.playback_url,
        protocol,
        enabled: row.publication_status === "published",
        priority: 0,
        rights
      }];
    });
  }
}
