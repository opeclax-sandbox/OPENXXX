import type { CatalogItem } from "../domain/types.js";
import { SourceRegistry } from "./source-registry.js";

export class CatalogAggregator {
  constructor(private readonly registry: SourceRegistry) {}

  getPublished(videoId: string): CatalogItem | null {
    const sources = this.registry.forVideo(videoId);
    if (sources.length === 0) return null;
    // Rights are evaluated again at playback time; catalog visibility is not a playback grant.
    const publishable = sources.some((source) => source.rights.status === "approved" && source.rights.canStream);
    if (!publishable) return null;
    return {
      id: videoId,
      title: videoId,
      sourceIds: sources.map((source) => source.id),
      visibility: "published"
    };
  }
}
