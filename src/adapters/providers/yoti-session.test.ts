import test from "node:test";
import assert from "node:assert/strict";
import { createYotiAgeSession } from "./yoti-session.js";

test("creates an OVER 18 production session with opaque reference", async () => {
  let requestBody: Record<string, unknown> | undefined;
  let requestUrl = "";
  const result = await createYotiAgeSession({
    apiToken: "test-token",
    sdkId: "12345678-1234-1234-1234-123456789012",
    notificationUrl: "https://api.example.com/v1/webhooks/yoti-age-assurance"
  }, "00000000-0000-4000-8000-000000000001", async (input, init) => {
    requestUrl = String(input);
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(JSON.stringify({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      expires_at: "2026-12-16T12:15:00.000Z"
    }), { status: 200 });
  });
  assert.equal(requestUrl, "https://age.yoti.com/api/v1/sessions");
  assert.equal(requestBody?.type, "OVER");
  assert.equal((requestBody?.age_estimation as { threshold: number }).threshold, 18);
  assert.equal(requestBody?.reference_id, "00000000-0000-4000-8000-000000000001");
  assert.match(result.userUrl, /^https:\/\/age\.yoti\.com\/\?sessionId=/);
});

test("routes sandbox sessions to the AVS sandbox API and hosted sandbox view", async () => {
  let requestUrl = "";
  const result = await createYotiAgeSession({
    apiToken: "sandbox-oauth-access-token",
    sdkId: "12345678-1234-1234-1234-123456789012",
    notificationUrl: "https://test.example.com/v1/webhooks/yoti-age-assurance",
    environment: "sandbox"
  }, "00000000-0000-4000-8000-000000000002", async (input) => {
    requestUrl = String(input);
    return new Response(JSON.stringify({
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      expires_at: "2026-12-16T12:15:00.000Z"
    }), { status: 200 });
  });
  assert.equal(requestUrl, "https://age.yoti.com/sandbox/api/v1/sessions");
  assert.match(result.userUrl, /^https:\/\/age\.yoti\.com\/sandbox\?sessionId=/);
  assert.match(result.userUrl, /sdkId=12345678/);
});

test("refuses insecure notification URLs and invalid SDK IDs", async () => {
  await assert.rejects(() => createYotiAgeSession({
    apiToken: "test", sdkId: "bad", notificationUrl: "http://api.example.com/webhook"
  }, "00000000-0000-4000-8000-000000000001"), /YOTI_CONFIGURATION_INVALID/);
});


test("uses the cached OAuth token provider when configured", async () => {
  let authorization = "";
  let tokenCalls = 0;
  await createYotiAgeSession({
    getAccessToken: async () => { tokenCalls += 1; return "yta-cached-token"; },
    sdkId: "12345678-1234-1234-1234-123456789012",
    notificationUrl: "https://test.example.com/v1/webhooks/yoti-age-assurance",
    environment: "sandbox"
  }, "00000000-0000-4000-8000-000000000003", async (_input, init) => {
    authorization = new Headers(init?.headers).get("authorization") ?? "";
    return new Response(JSON.stringify({
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      expires_at: "2026-12-16T12:15:00.000Z"
    }), { status: 200 });
  });
  assert.equal(authorization, "Bearer yta-cached-token");
  assert.equal(tokenCalls, 1);
});
