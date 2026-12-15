import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { SupabaseRestClient } from "../adapters/supabase/rest-client.js";
import { SupabaseSourceRepository } from "../adapters/supabase/source-repository.js";
import { SupabaseViewerIdentityAdapter } from "../adapters/supabase/viewer-identity.js";
import { CatalogAggregator } from "../services/catalog-aggregator.js";
import { DirectStreamingResolver } from "../services/direct-resolver.js";
import { SourceRegistry } from "../services/source-registry.js";

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

export interface SupabaseRuntimeConfig {
  url: string;
  publishableKey: string;
}

export function createApp(registry: SourceRegistry, allowlist: string[], supabase?: SupabaseRuntimeConfig) {
  const catalog = new CatalogAggregator(registry);
  const resolver = new DirectStreamingResolver(allowlist);

  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "GET" && url.pathname === "/health") {
      return json(res, 200, { status: "ok", service: "openxxx", stage: "foundation" });
    }
    if (req.method === "GET" && url.pathname.startsWith("/v1/supabase/catalog/")) {
      if (!supabase?.url || !supabase.publishableKey) {
        return json(res, 503, { error: "SUPABASE_NOT_CONFIGURED" });
      }
      const externalVideoId = decodeURIComponent(url.pathname.slice("/v1/supabase/catalog/".length));
      if (!externalVideoId || externalVideoId.length > 256) return json(res, 400, { error: "INVALID_VIDEO_ID" });
      try {
        const identity = await new SupabaseViewerIdentityAdapter(supabase.url, supabase.publishableKey)
          .authenticate(req.headers.authorization);
        if (!identity) return json(res, 401, { error: "AUTHENTICATION_REQUIRED" });
        const client = new SupabaseRestClient(supabase.url, supabase.publishableKey, req.headers.authorization!.slice(7));
        const sources = await new SupabaseSourceRepository(client).listApprovedStreamSources(externalVideoId);
        if (sources.length === 0) return json(res, 404, { error: "NOT_FOUND" });
        // Never expose provider playback URLs or signed credentials in catalog responses.
        return json(res, 200, {
          id: externalVideoId,
          title: externalVideoId,
          sourceIds: sources.map((source) => source.id),
          visibility: "published"
        });
      } catch {
        return json(res, 503, { error: "CATALOG_PROVIDER_UNAVAILABLE" });
      }
    }
    if (req.method === "GET" && url.pathname.startsWith("/v1/catalog/")) {
      const id = decodeURIComponent(url.pathname.slice("/v1/catalog/".length));
      const item = catalog.getPublished(id);
      return item ? json(res, 200, item) : json(res, 404, { error: "NOT_FOUND" });
    }
    if (req.method === "POST" && url.pathname === "/v1/playback") {
      // Fail closed until age assurance, entitlement, territory and signed delivery are integrated.
      return json(res, 503, { error: "PLAYBACK_GUARD_NOT_CONFIGURED", message: "Playback is disabled until all viewer and rights adapters are configured." });
    }
    return json(res, 404, { error: "NOT_FOUND" });
  });
}

export { DirectStreamingResolver };
