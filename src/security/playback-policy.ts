import type { Rights, ViewerContext } from "../domain/types.js";

export interface ViewerIdentity {
  id: string;
}

export interface AgeAssuranceProvider {
  isAssured(viewerId: string): Promise<boolean>;
}

export interface EntitlementProvider {
  canWatch(viewerId: string, videoId: string): Promise<boolean>;
}

export interface TerritoryProvider {
  getTerritory(viewerId: string): Promise<string | null>;
}

export class DenyUnconfiguredAgeAssurance implements AgeAssuranceProvider {
  async isAssured(): Promise<boolean> { return false; }
}

export class DenyUnconfiguredEntitlements implements EntitlementProvider {
  async canWatch(): Promise<boolean> { return false; }
}

export class UnknownTerritoryProvider implements TerritoryProvider {
  async getTerritory(): Promise<string | null> { return null; }
}

export class PlaybackPolicy {
  constructor(
    private readonly age: AgeAssuranceProvider = new DenyUnconfiguredAgeAssurance(),
    private readonly entitlement: EntitlementProvider = new DenyUnconfiguredEntitlements(),
    private readonly territory: TerritoryProvider = new UnknownTerritoryProvider()
  ) {}

  async buildViewerContext(
    identity: ViewerIdentity | null,
    videoId: string
  ): Promise<ViewerContext> {
    if (!identity) {
      return { subject: "", authenticated: false, ageAssured: false, entitled: false, territory: "ZZ" };
    }
    const [ageAssured, entitled, territory] = await Promise.all([
      this.age.isAssured(identity.id),
      this.entitlement.canWatch(identity.id, videoId),
      this.territory.getTerritory(identity.id)
    ]);
    return {
      subject: identity.id,
      authenticated: true,
      ageAssured,
      entitled,
      territory: territory ?? "ZZ"
    };
  }

  authorize(viewer: ViewerContext, rights: Rights): { allowed: boolean; reason?: string } {
    if (!viewer.authenticated) return { allowed: false, reason: "AUTHENTICATION_REQUIRED" };
    if (!viewer.ageAssured) return { allowed: false, reason: "AGE_ASSURANCE_REQUIRED" };
    if (!viewer.entitled) return { allowed: false, reason: "ENTITLEMENT_REQUIRED" };
    if (rights.status !== "approved" || !rights.canStream) return { allowed: false, reason: "STREAMING_RIGHTS_NOT_APPROVED" };
    if (rights.expiresAt) {
      const expiry = Date.parse(rights.expiresAt);
      if (!Number.isFinite(expiry) || expiry <= Date.now()) return { allowed: false, reason: "RIGHTS_EXPIRED" };
    }
    if (rights.territoryAllowlist.length === 0) return { allowed: false, reason: "TERRITORY_GRANT_MISSING" };
    if (!rights.territoryAllowlist.includes("*") && !rights.territoryAllowlist.includes(viewer.territory)) {
      return { allowed: false, reason: "TERRITORY_NOT_ALLOWED" };
    }
    if (viewer.territory === "ZZ") return { allowed: false, reason: "TERRITORY_UNKNOWN" };
    return { allowed: true };
  }
}
