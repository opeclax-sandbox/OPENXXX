import test from "node:test";
import assert from "node:assert/strict";
import { configureYotiSandboxResponse } from "./yoti-sandbox.js";

test("configures a real AVS sandbox mock outcome using the OAuth bearer token", async () => {
  let requestUrl = "";
  let requestBody: Record<string, unknown> = {};
  let auth = "";
  await configureYotiSandboxResponse({
    sdkId: "12345678-1234-1234-1234-123456789012",
    sessionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    getAccessToken: async () => "yta-sandbox-token"
  }, "COMPLETE", 21, "AGE_ESTIMATION", async (input, init) => {
    requestUrl = String(input);
    auth = new Headers(init?.headers).get("authorization") ?? "";
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(JSON.stringify({ message: "Response config set successfully" }), { status: 200 });
  });
  assert.equal(requestUrl, "https://age.yoti.com/sandbox/api/v1/sessions/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/response-config");
  assert.equal(auth, "Bearer yta-sandbox-token");
  assert.deepEqual(requestBody, { status: "COMPLETE", age: 21, method: "AGE_ESTIMATION" });
});

test("supports simulated under-18 failure and rejects invalid session inputs", async () => {
  let body: Record<string, unknown> = {};
  await configureYotiSandboxResponse({
    sdkId: "12345678-1234-1234-1234-123456789012",
    sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    apiToken: "sandbox-token"
  }, "FAIL", 17, "DOC_SCAN", async (_input, init) => {
    body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(null, { status: 200 });
  });
  assert.deepEqual(body, { status: "FAIL", age: 17, method: "DOC_SCAN" });
  await assert.rejects(() => configureYotiSandboxResponse({
    sdkId: "bad", sessionId: "not-a-uuid", apiToken: "token"
  }, "COMPLETE", 21), /YOTI_SANDBOX_MOCK_CONFIGURATION_INVALID/);
});
