import { SupabaseRestClient } from "./rest-client.js";
import type { PlaybackProtocol } from "../../domain/types.js";

interface ManagedMediaRow {
  catalog_id: string;
  object_key: string;
  protocol: PlaybackProtocol;
  status: "pending" | "ready" | "failed" | "blocked";
  content_type: string;
}

export interface ManagedMediaObject {
  catalogId: string;
  objectKey: string;
  protocol: PlaybackProtocol;
  contentType: string;
}

export class SupabaseManagedMediaRepository {
  constructor(private readonly adminClient: SupabaseRestClient) {}

  async getReadyObject(catalogId: string): Promise<ManagedMediaObject | null> {
    const rows = await this.adminClient.select<ManagedMediaRow>("managed_media_objects", {
      select: "catalog_id,object_key,protocol,status,content_type",
      catalog_id: `eq.${catalogId}`,
      status: "eq.ready",
      limit: "1"
    });
    const row = rows[0];
    if (!row || row.status !== "ready") return null;
    if (row.protocol !== "mp4" && row.protocol !== "hls") return null;
    if (row.protocol === "mp4" && row.content_type !== "video/mp4") return null;
    if (row.protocol === "hls" && row.content_type !== "application/vnd.apple.mpegurl") return null;
    return {
      catalogId: row.catalog_id,
      objectKey: row.object_key,
      protocol: row.protocol,
      contentType: row.content_type
    };
  }
}

export function createServerManagedMediaRepository(
  url: string,
  publishableKey: string,
  serviceRoleKey: string,
  fetcher: typeof fetch = fetch
): SupabaseManagedMediaRepository {
  if (!serviceRoleKey.trim()) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required on the server");
  return new SupabaseManagedMediaRepository(new SupabaseRestClient(url, publishableKey, serviceRoleKey, fetcher));
}
