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

test("denies an entitlement that expires while the authorization reads are in flight", async (t) => {
  const expiry = Date.parse("2026-12-15T12:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now: expiry - 1 });
  let finishRightsRead!: (response: Response) => void;
  const rightsRead = new Promise<Response>((resolve) => { finishRightsRead = resolve; });
  const client = new SupabaseRestClient("https://project.supabase.co", "sb_publishable_test", "server-only-token",
    async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/source_rights_grants")) return rightsRead;
      if (url.pathname.endsWith("/viewer_entitlements")) {
        assert.match(url.searchParams.get("or")!, /ends_at\.gt\.2026-12-15T11:59:59\.999Z/);
        return Response.json([{ status: "active", starts_at: "2026-12-01T00:00:00Z", ends_at: new Date(expiry).toISOString() }]);
      }
      return Response.json([]);
    });
  const snapshot = new SupabaseAuthorizationRepository(client).getSnapshot("user-id", "content-id", "catalog-id");
  t.mock.timers.setTime(expiry);
  finishRightsRead(Response.json([]));
  assert.equal((await snapshot).entitled, false);
});
