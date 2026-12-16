import test from "node:test";
import assert from "node:assert/strict";
import { PlaybackPolicy } from "./playback-policy.js";

const rights = {
  canStream: true, canDownload: false, canStore: false, reviewedAt: new Date().toISOString(),
  territoryAllowlist: ["VN"], status: "approved" as const, evidenceUrl: "https://rights.example/evidence",
  rightsHolder: "Test Rights Holder", licenseReference: "TEST-ONLY", expiresAt: null,
  performerAgeVerified: true, performerConsentVerified: true
};

test("denies unauthenticated viewers", async () => {
  const policy = new PlaybackPolicy(
    { async isAssured() { return true; } },
    { async canWatch() { return true; } },
    { async getTerritory() { return "VN"; } }
  );
  const viewer = await policy.buildViewerContext(null, "sample");
  assert.deepEqual(policy.authorize(viewer, rights), { allowed: false, reason: "AUTHENTICATION_REQUIRED" });
});

test("default providers fail closed when age and entitlement are not configured", async () => {
  const policy = new PlaybackPolicy();
  const viewer = await policy.buildViewerContext({ id: "test-user" }, "sample");
  assert.equal(policy.authorize(viewer, rights).allowed, false);
});

test("requires age assurance, entitlement and allowed territory", async () => {
  const policy = new PlaybackPolicy(
    { async isAssured() { return true; } },
    { async canWatch() { return true; } },
    { async getTerritory() { return "US"; } }
  );
  const viewer = await policy.buildViewerContext({ id: "test-user" }, "sample");
  assert.deepEqual(policy.authorize(viewer, rights), { allowed: false, reason: "TERRITORY_NOT_ALLOWED" });
});
