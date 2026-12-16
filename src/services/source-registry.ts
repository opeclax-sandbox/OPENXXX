import type { Source } from "../domain/types.js";

export class SourceRegistry {
  private readonly sources = new Map<string, Source>();

  register(source: Source): void {
    if (this.sources.has(source.id)) throw new Error(`Duplicate source id: ${source.id}`);
    this.sources.set(source.id, source);
  }

  get(sourceId: string): Source | undefined {
    return this.sources.get(sourceId);
  }

  forVideo(videoId: string): Source[] {
    return [...this.sources.values()]
      .filter((source) => source.canonicalVideoId === videoId && source.enabled)
      .sort((a, b) => a.priority - b.priority);
  }

  list(): Source[] {
    return [...this.sources.values()];
  }
}
