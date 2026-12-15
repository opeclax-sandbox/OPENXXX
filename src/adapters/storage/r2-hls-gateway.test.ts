import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { R2HlsGateway, rewriteHlsManifest, resolveHlsReference, type HlsObjectReader } from "./r2-hls-gateway.js";

const config = {
  accountId: "0123456789abcdef0123456789abcdef",
  bucket: "private-vod",
  accessKeyId: "test-access",
  secretAccessKey: "test-secret",
  tokenSecret: "a".repeat(48),
  publicBaseUrl: "https://api.example.test",
  ttlSeconds: 300
};

test("rewrites variant playlists, segments and key URI attributes to scoped gateway paths", () => {
  const output = rewriteHlsManifest(
    '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="keys/key.bin"\n#EXT-X-STREAM-INF:BANDWIDTH=100000\n720p/index.m3u8\n',
    "assets/movie/master.m3u8",
    "assets/movie/",
    (key) => `/signed/${key}`
  );
  assert.match(output, /URI="\/signed\/assets\/movie\/keys\/key.bin"/);
  assert.match(output, /\/signed\/assets\/movie\/720p\/index.m3u8/);
});

test("rejects absolute, query-bearing and root-escaping HLS references", () => {
  assert.throws(() => resolveHlsReference("assets/a/master.m3u8", "assets/a/", "../secret.ts"));
  assert.throws(() => resolveHlsReference("assets/a/master.m3u8", "assets/a/", "https://evil.test/x.ts"));
  assert.throws(() => resolveHlsReference("assets/a/master.m3u8", "assets/a/", "seg.ts?token=bad"));
});

test("issues scoped expiring tokens and rewrites nested manifest references", async () => {
  let now = Date.parse("2026-12-16T12:00:00.000Z");
  const calls: Array<{ key: string; range?: string }> = [];
  const reader: HlsObjectReader = {
    async getObject(_bucket, key, range) {
      calls.push({ key, ...(range ? { range } : {}) });
      if (key.endsWith("master.m3u8")) {
        return { body: Buffer.from("#EXTM3U\n#EXTINF:4,\nsegment-1.m4s\n") };
      }
      return { body: Readable.from([Buffer.from("segment")]), contentLength: 7 };
    }
  };
  const gateway = new R2HlsGateway(config, reader, () => now);
  const issued = gateway.createManifestUrl("assets/movie/master.m3u8", "viewer-1");
  assert.equal(Date.parse(issued.expiresAt), now + 300_000);
  const token = issued.url.split("/").pop()!;
  const manifest = await gateway.getObject(token);
  assert.match(manifest.manifest ?? "", /\/v1\/managed\/hls\//);
  const childToken = (manifest.manifest ?? "").split("\n").at(-2)?.split("/").pop();
  assert.ok(childToken);
  const segment = await gateway.getObject(childToken!);
  assert.equal(segment.contentType, "video/iso.segment");
  assert.equal(calls[1]?.key, "assets/movie/segment-1.m4s");
  assert.equal((segment.body as Readable).readable, true);
  now += 301_000;
  await assert.rejects(() => gateway.getObject(token), /HLS_TOKEN_EXPIRED_OR_INVALID/);
});

test("forwards HTTP range to R2 for segment byte-range requests", async () => {
  let observed: string | undefined;
  const reader: HlsObjectReader = {
    async getObject(_bucket, key, range) {
      observed = range;
      return { body: new Uint8Array([1, 2]), contentLength: 2, contentRange: "bytes 0-1/8" };
    }
  };
  const gateway = new R2HlsGateway(config, reader);
  const token = gateway.createManifestUrl("assets/movie/master.m3u8", "viewer-2").url.split("/").pop()!;
  const child = rewriteHlsManifest("#EXTM3U\npart.m4s\n", "assets/movie/master.m3u8", "assets/movie/",
    (key) => key).split("\n")[1]!;
  assert.equal(child, "assets/movie/part.m4s");
  const cap = (gateway as unknown as { issue(payload: unknown): string }).issue({
    v: 1, objectKey: child, rootPrefix: "assets/movie/", viewerId: "viewer-2",
    exp: Math.floor(Date.now() / 1000) + 300
  });
  const result = await gateway.getObject(cap, "bytes=0-1");
  assert.equal(observed, "bytes=0-1");
  assert.equal(result.contentRange, "bytes 0-1/8");
  assert.ok(token);
});
