import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createVerify } from "node:crypto";
import { MuxPlaybackSigner } from "./mux-playback-signer.js";

test("creates RS256 Mux playback token scoped to playback ID and expiry", () => {
  let now = Date.parse("2026-12-16T12:00:00.000Z");
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const signer = new MuxPlaybackSigner({
    signingKeyId: "test-key-id",
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    ttlSeconds: 600,
    playbackRestrictionId: "restrict-123"
  }, () => now);
  const result = signer.signPlaybackUrl("https://stream.mux.com/abcdefghijklmno123456789012345678901234567890.m3u8");
  const url = new URL(result.url);
  assert.equal(url.hostname, "stream.mux.com");
  assert.equal(url.pathname, "/abcdefghijklmno123456789012345678901234567890.m3u8");
  const [header, payload, signature] = url.searchParams.get("token")!.split(".");
  const claims = JSON.parse(Buffer.from(payload!, "base64url").toString("utf8")) as Record<string, unknown>;
  assert.equal(claims.sub, "abcdefghijklmno123456789012345678901234567890");
  assert.equal(claims.aud, "v");
  assert.equal(claims.kid, "test-key-id");
  assert.equal(claims.playback_restriction_id, "restrict-123");
  assert.equal(claims.exp, Math.floor(now / 1000) + 600);
  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${header}.${payload}`);
  verifier.end();
  assert.equal(verifier.verify(publicKey, Buffer.from(signature!, "base64url")), true);
  assert.equal(Date.parse(result.expiresAt), now + 600_000);
});

test("refuses public demo host, query strings, and malformed Mux playback IDs", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const signer = new MuxPlaybackSigner({
    signingKeyId: "test-key-id",
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString()
  });
  assert.throws(() => signer.signPlaybackUrl("https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8"));
  assert.throws(() => signer.signPlaybackUrl("https://stream.mux.com/abcdefghijklmno123456789012345678901234567890.m3u8?foo=bar"));
  assert.throws(() => signer.signPlaybackUrl("https://stream.mux.com/short.m3u8"));
});
