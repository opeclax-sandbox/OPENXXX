# Age assurance, entitlement and signed delivery integration

**Status:** vendor adapter source and test fixtures are present. No live vendor account, credential, R2 bucket or payment provider is connected.

## Age assurance provider: Yoti

Yoti Age Verification Service is the selected first integration target. The server creates an `OVER` session with an age threshold of 18 and enables age estimation, Digital ID and document scan methods. Actual method availability and account configuration remain subject to Yoti onboarding and applicable local rules.

### Start a verification session

Authenticated viewer endpoint:

```http
POST /v1/age-assurance/session
Authorization: Bearer <Supabase access token>
```

The API requires:
- Sandbox: `YOTI_PRIVATE_KEY_PEM` (or `YOTI_AVS_PRIVATE_KEY_PEM`), `YOTI_SDK_ID`, and `YOTI_NOTIFICATION_URL`. Production: `YOTI_API_TOKEN`, `YOTI_SDK_ID`, and `YOTI_NOTIFICATION_URL`.
- `TRUST_CLOUDFLARE_COUNTRY_HEADER=true`.
- A Cloudflare-proxied origin where direct origin access is blocked and Cloudflare overwrites `CF-IPCountry`.

The server generates a random opaque `reference_id`, binds the provider session to the authenticated Supabase viewer, and stores the trusted two-letter country code in `age_assurance_sessions`. It does not accept a viewer ID or country code from the request body.

The returned `verificationUrl` opens Yoti's hosted verification flow.

### Yoti AVS sandbox

For test runs, set `YOTI_ENVIRONMENT=sandbox`. The adapter then creates sessions at `https://age.yoti.com/sandbox/api/v1/sessions` and returns the hosted test view at `https://age.yoti.com/sandbox`. Production remains the default unless the environment is explicitly set to `sandbox`.

The AVS sandbox requires a verified Yoti organisation and a sandbox service with an SDK ID and a private PEM key from Yoti Hub. The server uses `YotiOAuthTokenProvider` to sign a short-lived JWT client assertion with PS384 (`iss` and `sub` set to `sdk:<SDK_ID>`, `aud` set to the Central Auth token URL, unique `jti`, and a 30-minute `iat`/`exp` window), then exchanges it at `https://auth.api.yoti.com/v1/oauth/token` using the `client_credentials` grant and `avs:sessions:create` scope. The bearer token is cached in process memory and reused until near expiry; a process restart causes a fresh token request. Store `YOTI_PRIVATE_KEY_PEM` only in the server secret manager; never commit it or expose it to browser bundles. `YOTI_API_TOKEN` remains a separate production bearer-token setting.

Run the sandbox sequence with a configured public HTTPS webhook:
1. Create an 18+ `OVER` session.
2. Use the sandbox UI or response-config API to simulate a passing result.
3. Verify the webhook signature, stored session ID and opaque reference ID.
4. Repeat with a failing result, duplicate notification and expired session.
5. Confirm only a verified sandbox outcome changes the test database and that no sandbox result is treated as production evidence.

Yoti sandbox responses are mocked and do not perform real age checks. A real webhook delivery test is still pending until the Yoti sandbox account, credentials and public notification endpoint are configured. The webhook must be publicly reachable over HTTPS. Return HTTP 200 only after durable idempotent processing; Yoti retries delivery when it does not receive a 200 response.

### Yoti notification

```http
POST /v1/webhooks/yoti-age-assurance
```

Yoti's notification signature is RSA-SHA256 with RSA-PSS padding. The official notification documentation publishes the verification public key and canonicalization rules, but its example JSON contains the literal placeholder `SIGNATURE`, not a valid signed fixture. Generated-key unit tests verify implementation mechanics; a genuine Yoti-signed fixture is still required to establish interoperability. Verification follows Yoti's documented canonicalization: remove `sequence_number` and `signature`, JSON serialize the remaining fields, remove whitespace, then verify the Base64 signature using the configured Yoti Age Verification public key.

Mapping:
- `session_key` + `reference_id` must match a pending server-created session.
- `state=COMPLETE` maps to `verified` only for the stored `OVER` / 18+ session.
- `FAIL`, `ERROR` and other non-success terminal states map to a non-authorizing rejected result.
- `id` + `sequence_number` form the idempotency event key.
- `evidence_id` is hashed before persistence.
- Country comes from the server-side session mapping, never from the notification body.
- Expired sessions, mismatched references, invalid signatures and stale sequence numbers do not authorize playback.

Set `AGE_ASSURANCE_VALIDITY_DAYS` only after selecting the re-verification policy for the applicable jurisdictions. It is deliberately not assigned a default.

### Yoti environment variables

```dotenv
YOTI_API_TOKEN= # production only
YOTI_PRIVATE_KEY_PEM= # sandbox only; server-side PEM private key
YOTI_AVS_PRIVATE_KEY_PEM= # optional alias for the same sandbox key
YOTI_SDK_ID=
YOTI_AGE_ASSURANCE_PUBLIC_KEY_PEM=
YOTI_NOTIFICATION_URL=https://api.example.com/v1/webhooks/yoti-age-assurance
AGE_ASSURANCE_VALIDITY_DAYS=
TRUST_CLOUDFLARE_COUNTRY_HEADER=false
```

## Entitlement issuer

The first issuer is the platform's own server-side `openxxx-entitlements` ledger, not a payment processor. The existing signed HMAC webhook contract remains:

- `POST /v1/webhooks/entitlements`
- `x-provider-event-id`
- `x-provider-timestamp` (Unix seconds, maximum five-minute skew)
- `x-provider-signature: sha256=<hex HMAC-SHA256(eventId.timestamp.rawBody)>`

Only server-to-server entitlement events may update the ledger. The browser cannot assert an active entitlement. A payment processor is not selected; obtain written acceptance for the adult-content business model before integrating any processor. Stripe's published restricted-business policy excludes pornography and sexually explicit media.

## Managed signed delivery

`POST /v1/playback` accepts `{"videoId":"…","deliveryMode":"managed"}`.

A response is issued only if:
- Supabase viewer authentication succeeds.
- Age assurance is verified and unexpired.
- The viewer has an active entitlement for this content.
- A current source rights grant explicitly allows streaming and storage in the viewer's territory.
- A `managed_media_objects` row for the catalog item has `status=ready`.
- The server has R2 credentials and the object key is validated.

R2 delivery uses a server-generated S3-compatible GET presigned URL with a 30–900 second lifetime. R2 presigned URLs are bearer tokens and must not be logged or persisted. The current adapter supports MP4 objects only. HLS remains blocked until a manifest/segment rewriting gateway is implemented; signing only the master playlist would not protect its child segments. Direct provider URLs also remain blocked until a provider-specific signer exists.

R2 configuration:

```dotenv
R2_ACCOUNT_ID=
R2_BUCKET=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_PLAYBACK_TTL_SECONDS=300
```

## Database and rollout

Migration: `supabase/migrations/20261216000100_add_rights_age_entitlement_and_provider_events.sql`.

The migration creates:
- `viewer_age_assurance`
- `viewer_entitlements`
- `source_rights_grants`
- `age_assurance_sessions`
- `provider_webhook_events`
- `managed_media_objects`

RLS is enabled and browser roles receive no table privileges. Only `service_role` is granted table access. The migration is validated by the repository's ephemeral PostgreSQL test, but it has not been applied to any Supabase project. A full Supabase CLI local stack test remains a separate step.

## Security boundary

- Never store raw DOB, ID images, selfie images, biometric templates, or raw provider notification payloads.
- Never expose service-role, Yoti API, Yoti public-key configuration or R2 credentials to browser bundles.
- Keep production media URLs and provider credentials out of the public repository.
- Playback must remain fail-closed when any provider, rights, territory, entitlement, storage mapping or signing dependency is unavailable.


For repeatable sandbox outcomes, the code also exposes `configureYotiSandboxResponse`. After creating a sandbox session, call the Yoti sandbox `PUT /sandbox/api/v1/sessions/{sessionId}/response-config` endpoint with:
- Pass: `{ status: "COMPLETE", age: 21, method: "AGE_ESTIMATION" }`
- Fail: `{ status: "FAIL", age: 17, method: "AGE_ESTIMATION" }`

Yoti's sandbox sends a webhook when a mocked check completes if `notification_url` is configured. Run pass and fail as separate sessions. For duplicate delivery, replay the exact captured signed notification without modifying its signed fields; the event sequence/idempotency checks must prevent a second state transition. For expiry, allow a short-TTL session to expire and confirm its later notification cannot establish a verified age state. Do not fabricate a real Yoti signature or treat local fixtures as a live provider event.

### Required Yoti secret names

- `YOTI_SDK_ID`: sandbox service SDK ID from Yoti Hub.
- `YOTI_PRIVATE_KEY_PEM`: private PEM key belonging to that sandbox service. Existing configurations may use `YOTI_AVS_PRIVATE_KEY_PEM` instead. If both are set, `YOTI_PRIVATE_KEY_PEM` takes precedence.
- `YOTI_AGE_ASSURANCE_PUBLIC_KEY_PEM`: Yoti public key used to verify webhook signatures.
- `YOTI_NOTIFICATION_URL`: public HTTPS webhook URL.
- `AGE_ASSURANCE_VALIDITY_DAYS`: approved policy value for the jurisdiction.
- `TRUST_CLOUDFLARE_COUNTRY_HEADER=true`: only after the origin is locked to Cloudflare and the header is overwritten at ingress.

The OAuth implementation uses a 30-minute PS384 assertion and caches the resulting bearer token. Never add the private key or bearer token to chat, source control, build artifacts or client-side environment variables.
