import test from "node:test";
import assert from "node:assert/strict";
import { createYotiAgeSession } from "./yoti-session.js";

test("creates an OVER 18 session with opaque reference and HTTPS notification URL", async () => {
  let requestBody: Record<string, unknown> | undefined;
  const result = await createYotiAgeSession({
    apiToken: "test-token",
    sdkId: "12345678-1234-1234-1234-123456789012",
    notificationUrl: "https://api.example.com/v1/webhooks/yoti-age-assurance"
  }, "00000000-0000-4000-8000-000000000001", async (_input, init) => {
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(JSON.stringify({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      expires_at: "2026-12-16T12:15:00.000Z"
    }), { status: 200 });
  });
  assert.equal(requestBody?.type, "OVER");
  assert.equal((requestBody?.age_estimation as { threshold: number }).threshold, 18);
  assert.equal(requestBody?.reference_id, "00000000-0000-4000-8000-000000000001");
  assert.match(result.userUrl, /sessionId=aaaaaaaa/);
});

test("refuses insecure notification URLs and invalid SDK IDs", async () => {
  await assert.rejects(() => createYotiAgeSession({
    apiToken: "test", sdkId: "bad", notificationUrl: "http://api.example.com/webhook"
  }, "00000000-0000-4000-8000-000000000001"), /YOTI_CONFIGURATION_INVALID/);
});
