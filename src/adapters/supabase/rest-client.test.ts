import test from "node:test";
import assert from "node:assert/strict";
import { SupabaseRestClient, SupabaseRequestError } from "./rest-client.js";

test("verifies viewer identity with the Supabase Auth endpoint", async () => {
  let requestedUrl = "";
  let authHeader = "";
  let apiKey = "";
  const client = new SupabaseRestClient(
    "https://project.supabase.co",
    "sb_publishable_test",
    "viewer-access-token",
    async (input, init) => {
      requestedUrl = String(input);
      authHeader = new Headers(init?.headers).get("authorization") ?? "";
      apiKey = new Headers(init?.headers).get("apikey") ?? "";
      return new Response(JSON.stringify({ id: "user-123" }), { status: 200 });
    }
  );
  const user = await client.getUser();
  assert.equal(user.id, "user-123");
  assert.equal(requestedUrl, "https://project.supabase.co/auth/v1/user");
  assert.equal(authHeader, "Bearer viewer-access-token");
  assert.equal(apiKey, "sb_publishable_test");
});

test("does not return upstream error bodies", async () => {
  const client = new SupabaseRestClient(
    "https://project.supabase.co",
    "sb_publishable_test",
    "expired-token",
    async () => new Response("sensitive upstream detail", { status: 401 })
  );
  await assert.rejects(client.getUser(), (error: unknown) => {
    assert.ok(error instanceof SupabaseRequestError);
    assert.equal(error.status, 401);
    assert.equal(error.message, "Supabase request rejected");
    return true;
  });
});
