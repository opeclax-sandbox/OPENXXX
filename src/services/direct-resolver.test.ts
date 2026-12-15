import test from "node:test";
import assert from "node:assert/strict";
import { validateProviderUrl } from "./direct-resolver.js";

test("accepts HTTPS URLs only on exact allowlisted hosts", () => {
  const url = validateProviderUrl("https://media.example.com/master.m3u8", ["media.example.com"]);
  assert.equal(url.hostname, "media.example.com");
});

test("rejects non-HTTPS schemes", () => {
  assert.throws(() => validateProviderUrl("http://media.example.com/a.m3u8", ["media.example.com"]));
});

test("rejects unlisted and local hosts", () => {
  assert.throws(() => validateProviderUrl("https://evil.example/master.m3u8", ["media.example.com"]));
  assert.throws(() => validateProviderUrl("https://127.0.0.1/a.m3u8", ["127.0.0.1"]));
});

test("does not accept subdomains implicitly", () => {
  assert.throws(() => validateProviderUrl("https://sub.media.example.com/a.m3u8", ["media.example.com"]));
});
