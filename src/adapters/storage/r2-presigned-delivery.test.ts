import test from "node:test";
import assert from "node:assert/strict";
import { R2PresignedDeliveryAdapter, type ObjectUrlSigner } from "./r2-presigned-delivery.js";

const config = {
  accountId: "1234567890abcdef1234567890abcdef",
  bucket: "openxxx-private",
  accessKeyId: "test-access",
  secretAccessKey: "test-secret",
  ttlSeconds: 120
};

test("returns a short-lived signed MP4 URL from the configured R2 host", async () => {
  const calls: unknown[][] = [];
  const signer: ObjectUrlSigner = {
    async signGet(bucket, key, ttl, contentType) {
      calls.push([bucket, key, ttl, contentType]);
      return "https://openxxx-private.1234567890abcdef1234567890abcdef.r2.cloudflarestorage.com/media/video-1.mp4?X-Amz-Signature=test";
    }
  };
  const adapter = new R2PresignedDeliveryAdapter(config, signer);
  const result = await adapter.createPlaybackUrl({
    objectKey: "media/video-1.mp4", protocol: "mp4", contentType: "video/mp4"
  });
  assert.equal(result.protocol, "mp4");
  assert.equal(new URL(result.url).protocol, "https:");
  assert.equal(calls[0]?.[2], 120);
  assert.ok(Date.parse(result.expiresAt) > Date.now());
});

test("rejects HLS until the manifest and segment rewrite gateway exists", async () => {
  const signer: ObjectUrlSigner = { async signGet() { throw new Error("must not sign"); } };
  const adapter = new R2PresignedDeliveryAdapter(config, signer);
  await assert.rejects(() => adapter.createPlaybackUrl({
    objectKey: "hls/master.m3u8", protocol: "hls", contentType: "application/vnd.apple.mpegurl"
  }), /HLS_MANIFEST_REWRITE_REQUIRED/);
});

test("rejects path traversal and untrusted signer hosts", async () => {
  const signer: ObjectUrlSigner = {
    async signGet(_bucket, key) {
      return key.includes("..") ? "https://openxxx-private.1234567890abcdef1234567890abcdef.r2.cloudflarestorage.com/ok"
        : "https://attacker.example/media.mp4";
    }
  };
  const adapter = new R2PresignedDeliveryAdapter(config, signer);
  await assert.rejects(() => adapter.createPlaybackUrl({
    objectKey: "../private.mp4", protocol: "mp4", contentType: "video/mp4"
  }), /MANAGED_OBJECT_KEY_INVALID/);
  await assert.rejects(() => adapter.createPlaybackUrl({
    objectKey: "media/video.mp4", protocol: "mp4", contentType: "video/mp4"
  }), /R2_SIGNER_RETURNED_UNTRUSTED_URL/);
});
