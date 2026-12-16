import { SupabaseRestClient } from "./rest-client.js";

export function createServerAuthorizationRepository(
  url: string,
  publishableKey: string,
  serviceRoleKey: string,
  fetcher: typeof fetch = fetch
): SupabaseAuthorizationRepository {
  if (!serviceRoleKey.trim()) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required on the server");
  const privilegedClient = new SupabaseRestClient(url, publishableKey, serviceRoleKey, fetcher);
  return new SupabaseAuthorizationRepository(privilegedClient);
}


interface AgeAssuranceRow {
  status: string;
  country_code: string | null;
  expires_at: string | null;
  revoked_at: string | null;
}

interface EntitlementRow {
  status: string;
  starts_at: string;
  ends_at: string | null;
}

interface RightsGrantRow {
  status: string;
  can_stream: boolean;
  can_download: boolean;
  can_store: boolean;
  territory_allowlist: string[];
  rights_holder: string | null;
  license_reference: string | null;
  evidence_uri: string | null;
  approved_by: string | null;
  approved_at: string | null;
  expires_at: string | null;
}

export interface ViewerAuthorizationSnapshot {
  ageAssured: boolean;
  territory: string | null;
  entitled: boolean;
  sourceRights: {
    canStream: boolean;
    canDownload: boolean;
    canStore: boolean;
    approved: boolean;
    territoryAllowlist: string[];
  };
}

/**
 * Server-only repository. Construct with a server-side Supabase service-role
 * credential. Never import this module into browser/client bundles.
 */
export class SupabaseAuthorizationRepository {
  constructor(private readonly adminClient: SupabaseRestClient) {}

  async getSnapshot(viewerId: string, contentId: string, catalogId: string): Promise<ViewerAuthorizationSnapshot> {
    const now = new Date().toISOString();
    const [ageRows, entitlementRows, rightsRows] = await Promise.all([
      this.adminClient.select<AgeAssuranceRow>("viewer_age_assurance", {
        select: "status,country_code,expires_at,revoked_at",
        viewer_id: `eq.${viewerId}`,
        status: "eq.verified",
        expires_at: `gt.${now}`,
        revoked_at: "is.null",
        order: "expires_at.desc",
        limit: "1"
      }),
      this.adminClient.select<EntitlementRow>("viewer_entitlements", {
        select: "status,starts_at,ends_at",
        viewer_id: `eq.${viewerId}`,
        content_id: `eq.${contentId}`,
        status: "eq.active",
        starts_at: `lte.${now}`,
        or: `(ends_at.is.null,ends_at.gt.${now})`,
        limit: "1"
      }),
      this.adminClient.select<RightsGrantRow>("source_rights_grants", {
        select: "status,can_stream,can_download,can_store,territory_allowlist,rights_holder,license_reference,evidence_uri,approved_by,approved_at,expires_at",
        catalog_id: `eq.${catalogId}`,
        status: "eq.approved",
        or: `(expires_at.is.null,expires_at.gt.${now})`,
        order: "approved_at.desc",
        limit: "1"
      })
    ]);

    const completedAt = Date.now();
    const age = ageRows[0];
    const entitlement = entitlementRows[0];
    const rights = rightsRows[0];
    const ageExpiry = age?.expires_at ? Date.parse(age.expires_at) : Number.NaN;
    const rightsExpiry = rights?.expires_at ? Date.parse(rights.expires_at) : null;
    const rightsComplete = Boolean(
      rights?.rights_holder && rights.license_reference && rights.evidence_uri && rights.approved_by && rights.approved_at &&
      rights.territory_allowlist.length > 0 &&
      (rightsExpiry === null || (Number.isFinite(rightsExpiry) && rightsExpiry > completedAt))
    );

    return {
      ageAssured: Boolean(age && Number.isFinite(ageExpiry) && ageExpiry > completedAt && !age.revoked_at),
      territory: age?.country_code ?? null,
      entitled: Boolean(entitlement &&
        (entitlement.ends_at === null || Date.parse(entitlement.ends_at) > completedAt)),
      sourceRights: {
        canStream: Boolean(rights?.can_stream && rightsComplete),
        canDownload: Boolean(rights?.can_download && rightsComplete),
        canStore: Boolean(rights?.can_store && rightsComplete),
        approved: Boolean(rights && rights.status === "approved" && rightsComplete),
        territoryAllowlist: rights?.territory_allowlist ?? []
      }
    };
  }
}
