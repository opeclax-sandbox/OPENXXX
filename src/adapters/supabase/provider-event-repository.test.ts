import test from "node:test";
import assert from "node:assert/strict";
import { SupabaseProviderEventRepository } from "./provider-event-repository.js";
import { SupabaseRestClient } from "./rest-client.js";

test("stores only hashed age proof references and records event metadata", async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const client = new SupabaseRestClient("https://project.supabase.co", "sb_publishable_test", "server-role-test",
    async (input, init) => {
      requests.push({ url: String(input), ...(init ? { init } : {}) });
      return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    });
  const repository = new SupabaseProviderEventRepository(client, {
    ageProvider: "age-vendor-test", entitlementIssuer: "billing-test"
  });
  await repository.saveAgeAssurance({
    eventId: "evt-age-1", viewerId: "00000000-0000-4000-8000-000000000001",
    status: "verified", countryCode: "VN", proofReference: "sensitive-provider-reference",
    verifiedAt: "2026-12-01T00:00:00.000Z", expiresAt: "2027-12-01T00:00:00.000Z",
    revokedAt: null, occurredAt: "2026-12-01T00:00:00.000Z"
  }, '{"test":"payload"}');

  const upsert = JSON.parse(String(requests[2]?.init?.body)) as Record<string, unknown>;
  assert.equal(typeof upsert.proof_reference_hash, "string");
  assert.equal(String(upsert.proof_reference_hash).length, 64);
  assert.equal(JSON.stringify(upsert).includes("sensitive-provider-reference"), false);
  assert.equal(requests[3]?.url.includes("provider_webhook_events"), true);
  assert.equal(requests[3]?.init?.method, "POST");
});

test("rejects stale age assurance events instead of overwriting newer state", async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const client = new SupabaseRestClient("https://project.supabase.co", "sb_publishable_test", "server-role-test",
    async (input, init) => {
      const url = String(input);
      requests.push({ url, ...(init ? { init } : {}) });
      const rows = url.includes("provider_webhook_events")
        ? []
        : [{ updated_at: "2027-01-01T00:00:00.000Z" }];
      return new Response(JSON.stringify(rows), { status: 200 });
    });
  const repository = new SupabaseProviderEventRepository(client, {
    ageProvider: "age-vendor-test", entitlementIssuer: "billing-test"
  });
  const result = await repository.saveAgeAssurance({
    eventId: "evt-old", viewerId: "00000000-0000-4000-8000-000000000001",
    status: "revoked", countryCode: "VN", proofReference: null,
    verifiedAt: null, expiresAt: null, revokedAt: "2026-12-01T00:00:00.000Z",
    occurredAt: "2026-12-01T00:00:00.000Z"
  }, '{"test":"old"}');
  assert.equal(result, "stale");
  assert.equal(requests.length, 2);
});

test("returns duplicate for an already processed identical event", async () => {
  const { createHash } = await import("node:crypto");
  const raw = '{"test":"same"}';
  const hash = createHash("sha256").update(raw).digest("hex");
  const client = new SupabaseRestClient("https://project.supabase.co", "sb_publishable_test", "server-role-test",
    async () => new Response(JSON.stringify([{ payload_hash: hash }]), { status: 200 }));
  const repository = new SupabaseProviderEventRepository(client, {
    ageProvider: "age-vendor-test", entitlementIssuer: "billing-test"
  });
  const result = await repository.saveAgeAssurance({
    eventId: "evt-repeat", viewerId: "00000000-0000-4000-8000-000000000001",
    status: "revoked", countryCode: "VN", proofReference: null,
    verifiedAt: null, expiresAt: null, revokedAt: "2026-12-01T00:00:00.000Z",
    occurredAt: "2026-12-01T00:00:00.000Z"
  }, raw);
  assert.equal(result, "duplicate");
});

