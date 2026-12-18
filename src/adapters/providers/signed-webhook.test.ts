import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { normalizeAgeAssuranceEvent, normalizeEntitlementEvent, verifyProviderSignature } from "./signed-webhook.js";

const secret = "test-only-webhook-secret";
const now = 1_800_000_000;
const eventId = "evt-test-1";
const timestamp = String(now);
const body = JSON.stringify({ eventId });
const signature = "sha256=" + createHmac("sha256", secret).update(`${eventId}.${timestamp}.${body}`).digest("hex");

test("verifies HMAC, timestamp freshness and event identity", () => {
  assert.equal(verifyProviderSignature(body, eventId, timestamp, signature, secret, now), true);
  assert.equal(verifyProviderSignature(body, eventId, timestamp, signature, secret, now + 301), false);
  assert.equal(verifyProviderSignature(body, "evt-other", timestamp, signature, secret, now), false);
  assert.equal(verifyProviderSignature(body, eventId, timestamp, signature.replace(/[a-f]/, "0"), secret, now), false);
});

test("normalizes only complete verified age assurance events", () => {
  const valid = {
    eventId, viewerId: "user-1", status: "verified", countryCode: "VN", proofReference: "provider-ref",
    verifiedAt: "2026-12-01T00:00:00.000Z", expiresAt: "2027-12-01T00:00:00.000Z",
    revokedAt: null, occurredAt: "2026-12-01T00:00:00.000Z"
  };
  assert.equal(normalizeAgeAssuranceEvent(valid, eventId)?.status, "verified");
  assert.equal(normalizeAgeAssuranceEvent({ ...valid, proofReference: null }, eventId), null);
  assert.equal(normalizeAgeAssuranceEvent({ ...valid, countryCode: "USA" }, eventId), null);
});

test("normalizes active entitlement only with a valid window", () => {
  const valid = {
    eventId, viewerId: "user-1", contentId: "content-1", entitlementCode: "watch",
    status: "active", externalReference: "order-ref", startsAt: "2026-12-01T00:00:00.000Z",
    endsAt: "2027-12-01T00:00:00.000Z", occurredAt: "2026-12-01T00:00:00.000Z"
  };
  assert.equal(normalizeEntitlementEvent(valid, eventId)?.status, "active");
  assert.equal(normalizeEntitlementEvent({ ...valid, endsAt: "2020-01-01T00:00:00.000Z" }, eventId), null);
  assert.equal(normalizeEntitlementEvent({ ...valid, eventId: "forged" }, eventId), null);
});

test("accepts explicit expired and revoked outcomes as non-authorizing states", () => {
  const base = {
    eventId, viewerId: "user-1", countryCode: "VN", proofReference: null,
    verifiedAt: null, expiresAt: null, revokedAt: null,
    occurredAt: "2026-12-01T00:00:00.000Z"
  };
  assert.equal(normalizeAgeAssuranceEvent({ ...base, status: "expired" }, eventId)?.status, "expired");
  assert.equal(normalizeAgeAssuranceEvent({
    ...base, status: "revoked", revokedAt: "2026-12-02T00:00:00.000Z"
  }, eventId)?.status, "revoked");
  assert.equal(normalizeEntitlementEvent({
    eventId, viewerId: "user-1", contentId: "content-1", entitlementCode: "watch",
    status: "revoked", externalReference: null, startsAt: "2026-12-01T00:00:00.000Z",
    endsAt: null, occurredAt: "2026-12-02T00:00:00.000Z"
  }, eventId)?.status, "revoked");
});
