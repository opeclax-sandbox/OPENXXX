import test from "node:test";
import assert from "node:assert/strict";
import { SupabaseProviderEventRepository } from "./provider-event-repository.js";
import { SupabaseRestClient } from "./rest-client.js";

test("stores only hashed age proof references and records event metadata", async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const client = new SupabaseRestClient("https://project.supabase.co", "sb_publishable_test", "server-role-test",
    async (input, init) => {
      requests.push({ url: String(input), ...(init ? { init } : {}) });
      return new Response(JSON.stringify("saved"), { status: 200, headers: { "content-type": "application/json" } });
    });
  const repository = new SupabaseProviderEventRepository(client, {
    ageProvider: "age-vendor-test", entitlementIssuer: "billing-test"
  });
  await repository.saveAgeAssurance({
    eventId: "evt-age-1", viewerId: "00000000-0000-4000-8000-000000000001",
    status: "verified", countryCode: "VN", proofReference: "sensitive-provider-reference",
    verifiedAt: "2026-12-01T00:00:00.000Z", expiresAt: "2027-12-01T00:00:00.000Z",
    revokedAt: null, occurredAt: "2026-12-01T00:00:00.000Z"
  }, '{"test":"sensitive-raw-content"}');

  assert.equal(requests.length, 1);
  assert.match(requests[0]!.url, /\/rest\/v1\/rpc\/save_provider_webhook_event$/);
  assert.equal(requests[0]!.init?.method, "POST");
  const args = JSON.parse(String(requests[0]!.init?.body));
  assert.match(args.p_state.proof_reference_hash, /^[a-f0-9]{64}$/);
  assert.match(args.p_payload_hash, /^[a-f0-9]{64}$/);
  assert.equal(args.p_event_id, "evt-age-1");
  assert.equal(JSON.stringify(args).includes("sensitive-provider-reference"), false);
  assert.equal(JSON.stringify(args).includes("sensitive-raw-content"), false);
});

test("preserves duplicate and conflicting replay results from the transactional write", async () => {
  for (const outcome of ["duplicate", "stale", "reused"]) {
    const client = new SupabaseRestClient("https://project.supabase.co", "sb_publishable_test", "server-role-test",
      async () => new Response(JSON.stringify(outcome)));
    const repository = new SupabaseProviderEventRepository(client, {
      ageProvider: "age-vendor-test", entitlementIssuer: "billing-test"
    });
    const save = repository.saveEntitlement({
      eventId: "evt-entitlement", viewerId: "00000000-0000-4000-8000-000000000001",
      contentId: "film", entitlementCode: "vod", status: "active", externalReference: null,
      startsAt: "2026-12-01T00:00:00.000Z", endsAt: null, occurredAt: "2026-12-01T00:00:00.000Z"
    }, '{"test":"same"}');
    if (outcome === "reused") await assert.rejects(save, /PROVIDER_EVENT_ID_REUSED/);
    else assert.equal(await save, outcome);
  }
});
