export type PlaybackProtocol = "hls" | "mp4";
export type DeliveryMode = "direct" | "managed";

export interface Rights {
  canStream: boolean;
  canDownload: boolean;
  canStore: boolean;
  reviewedAt: string | null;
  territoryAllowlist: string[];
  status: "pending" | "approved" | "rejected" | "expired";
  evidenceUrl?: string | null;
  rightsHolder?: string | null;
  licenseReference?: string | null;
  expiresAt?: string | null;
  performerAgeVerified?: boolean;
  performerConsentVerified?: boolean;
}

export interface Source {
  id: string;
  providerId: string;
  canonicalVideoId: string;
  url: string;
  protocol: PlaybackProtocol;
  enabled: boolean;
  priority: number;
  rights: Rights;
}

export interface CatalogItem {
  id: string;
  title: string;
  description?: string;
  posterUrl?: string;
  sourceIds: string[];
  visibility: "hidden" | "published";
}

export interface ViewerContext {
  subject: string;
  authenticated: boolean;
  ageAssured: boolean;
  entitled: boolean;
  territory: string;
}

export interface PlaybackDecision {
  mode: DeliveryMode;
  videoId: string;
  protocol: PlaybackProtocol;
  playbackUrl: string;
  expiresAt: string;
  sourceId: string;
}
