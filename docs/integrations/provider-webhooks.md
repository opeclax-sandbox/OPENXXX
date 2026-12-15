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
- `YOTI_SDK_ID`, `YOTI_AVS_PRIVATE_KEY_PEM`, and `YOTI_NOTIFICATION_URL`.
- `TRUST_CLOUDFLARE_COUNTRY_HEADER=true`.
- A Cloudflare-proxied origin where direct origin access is blocked and Cloudflare overwrites `CF-IPCountry`.

The server generates a random opaque `reference_id`, binds the provider session to the authenticated Supabase viewer, and stores the trusted two-letter country code in `age_assurance_sessions`. It does not accept a viewer ID or country code from the request body.

The returned `verificationUrl` opens Yoti's hosted verification flow.

### Yoti AVS sandbox

For test runs, set `YOTI_ENVIRONMENT=sandbox`. The adapter then creates sessions at `https://age.yoti.com/sandbox/api/v1/sessions` and returns the hosted test view at `https://age.yoti.com/sandbox`. Production remains the default unless the environment is explicitly set to `sandbox`.

The AVS sandbox requires a verified Yoti organisation, sandbox service/SDK ID and a private key from Yoti Hub. The adapter signs a short-lived JWT client assertion with PS384 (`iss` and `sub` set to `sdk:<SDK_ID>`, `aud` set to the Central Auth token URL, a unique `jti`, and a 30-minute `iat`/`exp` window), then exchanges it at `https://auth.api.yoti.com/v1/oauth/token` using the `client_credentials` grant and `avs:sessions:create` scope. The resulting bearer token is cached in process memory and reused until near expiry. Store `YOTI_AVS_PRIVATE_KEY_PEM` only in the server secret manager; never commit it or expose it to browser bundles.

Run the sandbox sequence with a configured public HTTPS webhook:
1. Create an 18+ `OVER` session.
2. Use the sandbox UI or response-config API to simulate a passing result.
3. Verify the webhook signature, stored session ID and opaque reference ID.
4. Repeat with a failing result, duplicate notification and expired session.
5. Confirm only a verified sandbox outcome changes the test database and that no sandbox result is treated as production evidence.

Yoti sandbox responses are mocked and do not perform real age checks. A real webhook delivery test is still pending until the Yoti sandbox account, credentials and public notification endpoint are configured. The endpoint must be publicly reachable over HTTPS and return HTTP 200 only after durable, idempotent processing; Yoti retries notifications when it does not receive a 200 response.

### Yoti notification

```http
POST /v1/webhooks/yoti-age-assurance
```

Yoti's notification signature is RSA-SHA256 with RSA-PSS padding. The official notification documentation provides the public verification key and canonicalization instructions; its example payload uses a placeholder signature, not a valid signed fixture. Therefore, locally generated-key tests validate the verifier mechanics but do not prove acceptance of a real Yoti-signed payload. Verification follows Yoti's documented canonicalization: remove `sequence_number` and `signature`, JSON serialize the remaining fields, remove whitespace, then verify the Base64 signature using the configured Yoti Age Verification public key.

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
YOTI_SDK_ID=
YOTI_AVS_PRIVATE_KEY_PEM=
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
