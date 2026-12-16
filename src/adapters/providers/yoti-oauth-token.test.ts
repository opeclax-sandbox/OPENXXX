import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createVerify, constants } from "node:crypto";
import { YotiOAuthTokenProvider } from "./yoti-oauth-token.js";

test("requests and caches an AVS OAuth token using a PS384 private-key JWT", async () => {
  let now = Date.parse("2026-12-16T12:00:00.000Z");
  let requests = 0;
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const provider = new YotiOAuthTokenProvider({
    sdkId: "12345678-1234-1234-1234-123456789012",
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString()
  }, async (input, init) => {
    requests += 1;
    assert.equal(String(input), "https://auth.api.yoti.com/v1/oauth/token");
    assert.equal(init?.method, "POST");
    const form = new URLSearchParams(String(init?.body));
    assert.equal(form.get("grant_type"), "client_credentials");
    assert.equal(form.get("scope"), "avs:sessions:create");
    assert.equal(form.get("client_assertion_type"), "urn:ietf:params:oauth:client-assertion-type:jwt-bearer");
    assert.equal(form.get("comment"), "openxxx-avs-sandbox");
    const assertion = form.get("client_assertion")!;
    const [header, payload, signature] = assertion.split(".");
    assert.equal(JSON.parse(Buffer.from(header!, "base64url").toString("utf8")).alg, "PS384");
    const claims = JSON.parse(Buffer.from(payload!, "base64url").toString("utf8")) as Record<string, unknown>;
    assert.equal(claims.iss, "sdk:12345678-1234-1234-1234-123456789012");
    assert.equal(claims.sub, claims.iss);
    assert.equal(claims.aud, "https://auth.api.yoti.com/v1/oauth/token");
    assert.equal(claims.exp, Math.floor(now / 1000) + 1800);
    const verifier = createVerify("RSA-SHA384");
    verifier.update(`${header}.${payload}`);
    verifier.end();
    assert.equal(verifier.verify({
      key: publicKey,
      padding: constants.RSA_PKCS1_PSS_PADDING,
      saltLength: constants.RSA_PSS_SALTLEN_DIGEST
    }, Buffer.from(signature!, "base64url")), true);
    return new Response(JSON.stringify({ access_token: "yta-test-access-token", expires_in: 2700, token_type: "bearer", scope: "avs:sessions:create" }), { status: 200 });
  }, () => now);

  assert.equal(await provider.getAccessToken(), "yta-test-access-token");
  assert.equal(await provider.getAccessToken(), "yta-test-access-token");
  assert.equal(requests, 1);
  now += 2_650_000;
  assert.equal(await provider.getAccessToken(), "yta-test-access-token");
  assert.equal(requests, 2);
});

test("fails closed for invalid Yoti OAuth credentials and token responses", async () => {
  assert.throws(() => new YotiOAuthTokenProvider({ sdkId: "bad", privateKeyPem: "not-a-key" }));
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const provider = new YotiOAuthTokenProvider({
    sdkId: "12345678-1234-1234-1234-123456789012",
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString()
  }, async () => new Response(JSON.stringify({ error: "invalid_scope" }), { status: 400 }));
  await assert.rejects(() => provider.getAccessToken(), /YOTI_OAUTH_TOKEN_REQUEST_FAILED/);
});
