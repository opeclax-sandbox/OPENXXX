import test from "node:test";
import assert from "node:assert/strict";
import { SupabaseAuthorizationRepository } from "./authorization-repository.js";
import { SupabaseRestClient } from "./rest-client.js";

test("fails closed when age, entitlement and rights records are missing", async () => {
  const client = new SupabaseRestClient("https://project.supabase.co", "sb_publishable_test", "server-only-token",
    async () => new Response("[]", { status: 200 }));
  const repository = new SupabaseAuthorizationRepository(client);
  const result = await repository.getSnapshot("user-id", "content-id", "catalog-id");
  assert.equal(result.ageAssured, false);
  assert.equal(result.entitled, false);
  assert.equal(result.sourceRights.approved, false);
  assert.equal(result.sourceRights.canStream, false);
});

test("does not treat incomplete rights evidence as an approved streaming grant", async () => {
  const responses = [
    [{ status: "verified", country_code: "VN", expires_at: "2099-01-01T00:00:00.000Z", revoked_at: null }],
    [{ status: "active", starts_at: "2020-01-01T00:00:00.000Z", ends_at: null }],
    [{ status: "approved", can_stream: true, can_download: false, can_store: false, territory_allowlist: [], rights_holder: null, license_reference: "LIC-1", evidence_uri: "https://rights.example/evidence", expires_at: null }]
  ];
  const client = new SupabaseRestClient("https://project.supabase.co", "sb_publishable_test", "server-only-token",
    async () => new Response(JSON.stringify(responses.shift()), { status: 200 }));
  const repository = new SupabaseAuthorizationRepository(client);
  const result = await repository.getSnapshot("user-id", "content-id", "catalog-id");
  assert.equal(result.ageAssured, true);
  assert.equal(result.entitled, true);
  assert.equal(result.sourceRights.approved, false);
  assert.equal(result.sourceRights.canStream, false);
});
