import test from "node:test";
import assert from "node:assert/strict";
import { constants, generateKeyPairSync, sign } from "node:crypto";
import { normalizeYotiNotification, verifyYotiNotification, type YotiNotification } from "./yoti-age-assurance.js";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const context = {
  providerSessionId: "session-1",
  referenceId: "opaque-ref-1",
  viewerId: "00000000-0000-4000-8000-000000000001",
  countryCode: "VN",
  verificationType: "OVER" as const,
  threshold: 18 as const
};

function signedPayload(): YotiNotification {
  const payload = {
    method: "AGE_ESTIMATION",
    age: 28,
    session_key: "session-1",
    reference_id: "opaque-ref-1",
    id: "2480375e-ddc0-4832-9b82-b1d14af5cf75",
    timestamp: 1_800_000_000,
    evidence_id: "da4070de-3d34-44d7-86d4-7d6fdf547740",
    state: "COMPLETE",
    check_type: "PASSIVE",
    sequence_number: 1
  };
  const { sequence_number: _sequence, ...signedFields } = payload;
  const canonical = JSON.stringify(signedFields).replace(/\s/g, "");
  const signature = sign("sha256", Buffer.from(canonical), {
    key: privateKey,
    padding: constants.RSA_PKCS1_PSS_PADDING,
    saltLength: 32
  }).toString("base64");
  return { ...payload, signature };
}

test("verifies Yoti RSA-PSS signature and rejects altered signed fields", () => {
  const payload = signedPayload();
  assert.equal(verifyYotiNotification(payload, publicKey.export({ type: "spki", format: "pem" }).toString()), true);
  assert.equal(verifyYotiNotification({ ...payload, state: "FAIL" }, publicKey.export({ type: "spki", format: "pem" }).toString()), false);
  assert.equal(verifyYotiNotification(payload, "not-a-public-key"), false);
});

test("maps Yoti COMPLETE only to an 18+ verified event with session-bound viewer", () => {
  const payload = signedPayload();
  const event = normalizeYotiNotification(payload, context, 30, new Date(1_800_000_100_000));
  assert.equal(event?.status, "verified");
  assert.equal(event?.viewerId, context.viewerId);
  assert.equal(event?.countryCode, "VN");
  assert.equal(event?.proofReference, payload.evidence_id);
  assert.equal(event?.expiresAt, new Date(1_802_592_000_000).toISOString());
});

test("fails closed for mismatched sessions, invalid thresholds and non-COMPLETE states", () => {
  const payload = signedPayload();
  assert.equal(normalizeYotiNotification(payload, { ...context, referenceId: "wrong" }, 30), null);
  assert.equal(normalizeYotiNotification(payload, { ...context, threshold: 16 }, 30), null);\n  assert.equal(normalizeYotiNotification(payload, { ...context, providerExpiresAt: "2026-12-01T00:00:00.000Z" }, 30, new Date(1_800_000_100_000)), null);
  assert.equal(normalizeYotiNotification({ ...payload, state: "ERROR" }, context, 30)?.status, "rejected");
  assert.equal(normalizeYotiNotification(payload, context, 0), null);
});
