import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { Readable } from "node:stream";
import { R2HlsGateway } from "../adapters/storage/r2-hls-gateway.js";
import { SourceRegistry } from "../services/source-registry.js";
import { createApp } from "./server.js";

test("HLS segment responses terminate when the upstream body errors or closes early", async (t) => {
  for (const failure of ["error", "close"] as const) {
    await t.test(failure, async () => {
      let started = false;
      const body = new Readable({
        read() {
          if (started) return;
          started = true;
          this.push("partial");
          setImmediate(() => this.destroy(failure === "error" ? new Error("upstream error") : undefined));
        }
      });
      const gateway = new R2HlsGateway({
        accountId: "0123456789abcdef0123456789abcdef",
        bucket: "private-vod", accessKeyId: "test-access", secretAccessKey: "test-secret",
        tokenSecret: "a".repeat(48), publicBaseUrl: "https://api.example.test", ttlSeconds: 300
      }, {
        async getObject(_bucket, key) {
          return key.endsWith(".m3u8")
            ? { body: Buffer.from("#EXTM3U\nsegment.m4s\n") }
            : { body, contentLength: 100_000 };
        }
      });
      const rootToken = gateway.createManifestUrl("assets/movie/master.m3u8", "viewer").url.split("/").pop()!;
      const manifest = await gateway.getObject(rootToken);
      const segmentPath = manifest.manifest!.split("\n").find((line) => line.startsWith("/v1/managed/hls/"));
      assert.ok(segmentPath);

      const server = createApp(new SourceRegistry(), [], undefined, {}, undefined, gateway);
      server.listen(0, "127.0.0.1");
      try {
        await once(server, "listening");
        const address = server.address();
        assert.ok(address && typeof address !== "string");
        await assert.rejects(async () => {
          const response = await fetch(`http://127.0.0.1:${address.port}${segmentPath}`, {
            signal: AbortSignal.timeout(2_000)
          });
          await response.arrayBuffer();
        }, { name: "TypeError" });
      } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      }
    });
  }
});


test("Yoti OAuth diagnostic is authenticated and never returns the access token", async () => {
  let calls = 0;
  const server = createApp(new SourceRegistry(), [], undefined, {
    yotiEnvironment: "sandbox",
    yotiSdkId: "1234567890abcdef",
    yotiOAuthDiagnosticToken: "diagnostic-secret",
    async yotiGetAccessToken() { calls++; return "do-not-return-this-token"; }
  });
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const endpoint = `http://127.0.0.1:${address.port}/internal/yoti/oauth-check`;
    const denied = await fetch(endpoint, { method: "POST" });
    assert.equal(denied.status, 401);
    assert.equal(calls, 0);
    const accepted = await fetch(endpoint, { method: "POST", headers: { authorization: "Bearer diagnostic-secret" } });
    assert.equal(accepted.status, 200);
    const body = await accepted.json() as Record<string, unknown>;
    assert.deepEqual(body, { ok: true, provider: "yoti", environment: "sandbox", check: "oauth_token_acquired" });
    assert.equal(JSON.stringify(body).includes("do-not-return-this-token"), false);
    assert.equal(calls, 1);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
