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

function generateSandboxKeyPair() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 3072 });
  return {
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    publicKey
  };
}

const authUrl = "https://auth.api.yoti.com/v1/oauth/token";
const sandboxSessionsUrl = "https://age.yoti.com/sandbox/api/v1/sessions";
const issuedAt = Date.parse("2027-01-01T00:00:00.500Z");
const sandboxSdkId = "98765432-4321-4321-4321-210987654321";
const { privateKeyPem, publicKey } = generateSandboxKeyPair();

function tokenResponse(accessToken: string, expiresIn = 120): Response {
  return Response.json({ access_token: accessToken, expires_in: expiresIn });
}

test("signs a fresh PS384 assertion when a sandbox token reaches the refresh window", async () => {
  const assertionIds = new Set<string>();
  const config = { sdkId: sandboxSdkId, privateKeyPem };
  const tokenFetcher: typeof fetch = async (input, init) => {
    assert.equal(String(input), authUrl);
    assert.equal(init?.method, "POST");
    assert.equal(new Headers(init?.headers).get("content-type"), "application/x-www-form-urlencoded");
    const form = new URLSearchParams(String(init?.body));
    assert.equal(form.get("grant_type"), "client_credentials");
    assert.equal(form.get("scope"), "avs:sessions:create");
    assert.equal(form.get("client_assertion_type"), "urn:ietf:params:oauth:client-assertion-type:jwt-bearer");
    const assertion = form.get("client_assertion");
    assert.ok(assertion);
    const [header, claims, signature] = assertion.split(".");
    assert.ok(header && claims && signature);
    assert.deepEqual(JSON.parse(Buffer.from(header, "base64url").toString()), { alg: "PS384", typ: "JWT" });
    const decoded = JSON.parse(Buffer.from(claims, "base64url").toString()) as Record<string, unknown>;
    assert.equal(decoded.iss, `sdk:${config.sdkId}`);
    assert.equal(decoded.sub, decoded.iss);
    assert.equal(decoded.aud, authUrl);
    const expectedIat = Math.floor(issuedAt / 1000) + (assertionIds.size === 0 ? 0 : 60);
    assert.equal(decoded.iat, expectedIat);
    assert.equal(decoded.exp, expectedIat + 1800);
    assert.ok(typeof decoded.jti === "string" && decoded.jti.length > 0);
    assert.equal(assertionIds.has(decoded.jti), false, "each exchange needs a unique assertion ID");
    assertionIds.add(decoded.jti);
    assert.equal(cryptoVerify("sha384", Buffer.from(`${header}.${claims}`), {
      key: publicKey,
      padding: constants.RSA_PKCS1_PSS_PADDING,
      saltLength: 48
    }, Buffer.from(signature, "base64url")), true);
    return tokenResponse(`sandbox-token-${assertionIds.size}`);
  };

  assert.equal(await createYotiSandboxAccessToken(config, tokenFetcher, issuedAt), "sandbox-token-1");
  assert.equal(await createYotiSandboxAccessToken(config, tokenFetcher, issuedAt + 59_999), "sandbox-token-1");
  assert.equal(await createYotiSandboxAccessToken(config, tokenFetcher, issuedAt + 60_000), "sandbox-token-2");
  assert.equal(await createYotiSandboxAccessToken(config, tokenFetcher, issuedAt + 60_001), "sandbox-token-2");
  assert.equal(assertionIds.size, 2);
});

test("keeps sandbox tokens separate across SDK IDs and private keys", async () => {
  const original = { sdkId: "sandbox-cache-sdk", privateKeyPem };
  const differentSdk = { ...original, sdkId: "sandbox-other-sdk" };
  const rotated = { ...original, privateKeyPem: generateSandboxKeyPair().privateKeyPem };
  let authCalls = 0;
  const fetcher: typeof fetch = async () => tokenResponse(`sandbox-token-${++authCalls}`);

  assert.equal(await createYotiSandboxAccessToken(original, fetcher, issuedAt), "sandbox-token-1");
  assert.equal(await createYotiSandboxAccessToken(differentSdk, fetcher, issuedAt), "sandbox-token-2");
  assert.equal(await createYotiSandboxAccessToken(rotated, fetcher, issuedAt), "sandbox-token-3");
  assert.equal(await createYotiSandboxAccessToken(original, fetcher, issuedAt), "sandbox-token-1");
  assert.equal(authCalls, 3);
});

test("rejects invalid OAuth configuration or signing keys before sending a request", async (t) => {
  const config = { sdkId: sandboxSdkId, privateKeyPem };
  const fetcher: typeof fetch = async () => assert.fail("invalid credentials must not reach Central Auth");
  const cases = [
    { name: "invalid SDK ID", config: { ...config, sdkId: "bad" }, error: "YOTI_OAUTH_CONFIGURATION_INVALID" },
    { name: "blank key", config: { ...config, privateKeyPem: " \n" }, error: "YOTI_OAUTH_CONFIGURATION_INVALID" },
    { name: "unparseable key", config: { ...config, privateKeyPem: "not a private key" }, error: "YOTI_OAUTH_PRIVATE_KEY_INVALID" }
  ];
  for (const { name, config, error } of cases) {
    await t.test(name, async () => {
      await assert.rejects(createYotiSandboxAccessToken(config, fetcher, issuedAt), { message: error });
    });
  }
});

test("rejects invalid OAuth token responses without caching them", async (t) => {
  const cases = [
    { name: "missing token", body: '{"expires_in":120}' },
    { name: "numeric token", body: '{"access_token":42,"expires_in":120}' },
    { name: "empty token", body: '{"access_token":"","expires_in":120}' },
    { name: "missing lifetime", body: '{"access_token":"invalid"}' },
    { name: "string lifetime", body: '{"access_token":"invalid","expires_in":"120"}' },
    { name: "non-finite lifetime", body: '{"access_token":"invalid","expires_in":1e309}' },
    { name: "lifetime below 120 seconds", body: '{"access_token":"invalid","expires_in":119}' }
  ];
  for (const [index, { name, body }] of cases.entries()) {
    await t.test(name, async () => {
      const config = { sdkId: `sandbox-response-${index}`, privateKeyPem };
      await assert.rejects(
        createYotiSandboxAccessToken(config, async () => new Response(body), issuedAt),
        { message: "YOTI_OAUTH_TOKEN_RESPONSE_INVALID" }
      );
      assert.equal(await createYotiSandboxAccessToken(config, async () => tokenResponse("valid"), issuedAt), "valid");
    });
  }
});

test("creates sandbox sessions through AVS and reuses the Central Auth token", async () => {
  const config = {
    sdkId: "87654321-4321-4321-4321-210987654321",
    privateKeyPem,
    notificationUrl: "https://test.example.com/v1/webhooks/yoti-age-assurance",
    ttlSeconds: 600
  };
  const referenceIds = [
    "00000000-0000-4000-8000-000000000003",
    "00000000-0000-4000-8000-000000000004"
  ];
  const expiresAt = "2027-01-01T00:15:00.000Z";
  const requestedReferences: string[] = [];
  const calls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    calls.push(String(input));
    if (String(input) === authUrl) {
      return tokenResponse("sandbox-access-token", 1800);
    }
    assert.equal(String(input), sandboxSessionsUrl);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), "Bearer sandbox-access-token");
    assert.equal(headers.get("yoti-sdk-id"), config.sdkId);
    const body = JSON.parse(String(init?.body));
    assert.equal(body.notification_url, config.notificationUrl);
    assert.equal(body.ttl, config.ttlSeconds);
    requestedReferences.push(body.reference_id);
    return Response.json({ id: `sandbox-session-${requestedReferences.length}`, expires_at: expiresAt });
  };

  for (const [index, referenceId] of referenceIds.entries()) {
    const session = await createYotiSandboxAgeSession(config, referenceId, fetcher);
    assert.equal(session.sessionId, `sandbox-session-${index + 1}`);
    assert.equal(session.referenceId, referenceId);
    assert.equal(session.expiresAt, expiresAt);
    const userUrl = new URL(session.userUrl);
    assert.equal(userUrl.origin + userUrl.pathname, "https://age.yoti.com/sandbox");
    assert.equal(userUrl.searchParams.get("sessionId"), session.sessionId);
    assert.equal(userUrl.searchParams.get("sdkId"), config.sdkId);
    assert.equal(userUrl.href.includes("sandbox-access-token"), false);
  }
  assert.deepEqual(requestedReferences, referenceIds);
  assert.deepEqual(calls, [authUrl, sandboxSessionsUrl, sandboxSessionsUrl]);
});

test("does not create a sandbox session if Central Auth rejects the token request", async () => {
  const config = {
    sdkId: "sandbox-denied-sdk",
    privateKeyPem,
    notificationUrl: "https://test.example.com/v1/webhooks/yoti-age-assurance"
  };
  const calls: string[] = [];
  await assert.rejects(createYotiSandboxAgeSession(config, "00000000-0000-4000-8000-000000000005", async (input) => {
    calls.push(String(input));
    return Response.json({ access_token: "must-not-use", expires_in: 1800 }, { status: 401 });
  }), { message: "YOTI_OAUTH_TOKEN_REQUEST_FAILED" });
  assert.deepEqual(calls, [authUrl]);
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
