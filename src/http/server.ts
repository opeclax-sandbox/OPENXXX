import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { CatalogAggregator } from "../services/catalog-aggregator.js";
import { DirectStreamingResolver } from "../services/direct-resolver.js";
import { SourceRegistry } from "../services/source-registry.js";

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

export function createApp(registry: SourceRegistry, allowlist: string[]) {
  const catalog = new CatalogAggregator(registry);
  const resolver = new DirectStreamingResolver(allowlist);

  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "GET" && url.pathname === "/health") {
      return json(res, 200, { status: "ok", service: "openxxx", stage: "foundation" });
    }
    if (req.method === "GET" && url.pathname.startsWith("/v1/catalog/")) {
      const id = decodeURIComponent(url.pathname.slice("/v1/catalog/".length));
      const item = catalog.getPublished(id);
      return item ? json(res, 200, item) : json(res, 404, { error: "NOT_FOUND" });
    }
    if (req.method === "POST" && url.pathname === "/v1/playback") {
      // Fail closed until production auth, age assurance, entitlement and territory adapters exist.
      return json(res, 503, { error: "PLAYBACK_GUARD_NOT_CONFIGURED", message: "Playback is disabled until viewer and rights adapters are configured." });
    }
    return json(res, 404, { error: "NOT_FOUND" });
  });
}

export { DirectStreamingResolver };
