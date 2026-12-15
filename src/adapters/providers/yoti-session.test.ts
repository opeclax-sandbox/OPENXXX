import test from "node:test";
import assert from "node:assert/strict";
import { constants, generateKeyPairSync, verify as cryptoVerify } from "node:crypto";
import { createYotiAgeSession, createYotiSandboxAccessToken, createYotiSandboxAgeSession } from "./yoti-session.js";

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


test("mints a Yoti AVS sandbox OAuth token with a PS384 client assertion and reuses it", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 3072 });
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  let authCalls = 0;
  const tokenFetcher: typeof fetch = async (input, init) => {
    authCalls += 1;
    assert.equal(String(input), "https://auth.api.yoti.com/v1/oauth/token");
    assert.equal(init?.method, "POST");
    const form = new URLSearchParams(String(init?.body));
    assert.equal(form.get("grant_type"), "client_credentials");
    assert.equal(form.get("scope"), "avs:sessions:create");
    assert.equal(form.get("client_assertion_type"), "urn:ietf:params:oauth:client-assertion-type:jwt-bearer");
    const assertion = form.get("client_assertion");
    assert.ok(assertion);
    const [header, claims, signature] = assertion.split(".");
    assert.equal(JSON.parse(Buffer.from(header, "base64url").toString()).alg, "PS384");
    const decoded = JSON.parse(Buffer.from(claims, "base64url").toString()) as Record<string, unknown>;
    assert.equal(decoded.iss, "sdk:12345678-1234-1234-1234-123456789012");
    assert.equal(decoded.sub, decoded.iss);
    assert.equal(decoded.aud, "https://auth.api.yoti.com/v1/oauth/token");
    assert.equal((decoded.exp as number) - (decoded.iat as number), 1800);
    assert.equal(cryptoVerify("sha384", Buffer.from(`${header}.${claims}`), {
      key: publicKeyPem,
      padding: constants.RSA_PKCS1_PSS_PADDING,
      saltLength: 48
    }, Buffer.from(signature, "base64url")), true);
    return new Response(JSON.stringify({ access_token: "sandbox-access-token", expires_in: 1800 }), { status: 200 });
  };
  const config = { sdkId: "12345678-1234-1234-1234-123456789012", privateKeyPem };
  assert.equal(await createYotiSandboxAccessToken(config, tokenFetcher), "sandbox-access-token");
  assert.equal(await createYotiSandboxAccessToken(config, tokenFetcher), "sandbox-access-token");
  assert.equal(authCalls, 1);
});

test("creates a sandbox session through Central Auth then AVS using the cached bearer token", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 3072 });
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const calls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    calls.push(String(input));
    if (String(input) === "https://auth.api.yoti.com/v1/oauth/token") {
      return new Response(JSON.stringify({ access_token: "sandbox-access-token", expires_in: 1800 }), { status: 200 });
    }
    assert.equal(String(input), "https://age.yoti.com/sandbox/api/v1/sessions");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer sandbox-access-token");
    return new Response(JSON.stringify({
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      expires_at: "2027-01-01T00:15:00.000Z"
    }), { status: 200 });
  };
  const session = await createYotiSandboxAgeSession({
    sdkId: "87654321-4321-4321-4321-210987654321",
    privateKeyPem,
    notificationUrl: "https://test.example.com/v1/webhooks/yoti-age-assurance"
  }, "00000000-0000-4000-8000-000000000003", fetcher);
  assert.deepEqual(calls, [
    "https://auth.api.yoti.com/v1/oauth/token",
    "https://age.yoti.com/sandbox/api/v1/sessions"
  ]);
  assert.equal(session.userUrl.startsWith("https://age.yoti.com/sandbox?sessionId="), true);
});
