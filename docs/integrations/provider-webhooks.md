# Provider webhook integration contract

**Status:** generic server-side adapter implemented; no real vendor or issuer is configured.

## Endpoints

- `POST /v1/webhooks/age-assurance`
- `POST /v1/webhooks/entitlements`

Both endpoints require the following headers:

- `x-provider-event-id`: stable event identifier.
- `x-provider-timestamp`: Unix timestamp in seconds.
- `x-provider-signature`: `sha256=<hex HMAC-SHA256>`.

The signature input is exactly:

```text
event-id.timestamp.raw-request-body
```

The timestamp must be within five minutes of server time. The HMAC is compared with a constant-time comparison. The raw body is capped at 16 KiB. A browser-supplied status or query parameter is never accepted as proof.

## Age-assurance payload

```json
{
  "eventId": "evt_123",
  "viewerId": "00000000-0000-4000-8000-000000000001",
  "status": "verified",
  "countryCode": "VN",
  "proofReference": "opaque-provider-reference",
  "verifiedAt": "2026-12-01T00:00:00.000Z",
  "expiresAt": "2027-12-01T00:00:00.000Z",
  "revokedAt": null,
  "occurredAt": "2026-12-01T00:00:00.000Z"
}
```

Accepted status values: `verified`, `expired`, `revoked`, `rejected`. A verified result requires a two-letter country code, proof reference, verification time and a later expiry. Only a SHA-256 hash of the proof reference is persisted.

## Entitlement payload

```json
{
  "eventId": "evt_456",
  "viewerId": "00000000-0000-4000-8000-000000000001",
  "contentId": "content-123",
  "entitlementCode": "watch",
  "status": "active",
  "externalReference": "opaque-order-reference",
  "startsAt": "2026-12-01T00:00:00.000Z",
  "endsAt": "2027-12-01T00:00:00.000Z",
  "occurredAt": "2026-12-01T00:00:00.000Z"
}
```

Accepted status values: `active`, `expired`, `revoked`. Entitlement is scoped to one viewer, one content ID and one entitlement code. Only a hash of the external reference is persisted.

## Operational controls

- Configure separate random secrets using `AGE_ASSURANCE_WEBHOOK_SECRET` and `ENTITLEMENT_WEBHOOK_SECRET`.
- Configure provider identifiers using `AGE_ASSURANCE_PROVIDER` and `ENTITLEMENT_ISSUER`.
- Keep all secrets server-side. Never expose service-role or webhook secrets to a browser or public build.
- The proposal adds unique keys for provider/viewer and viewer/content/entitlement/issuer upserts, plus `provider_webhook_events` to retain event IDs and payload hashes without raw payloads.
- Older events are rejected when their occurrence timestamp predates the latest stored record timestamp.
- A real provider still needs an explicit field/status mapping and a test delivery before its webhook can be enabled.

## Playback remains locked

`POST /v1/playback` now authenticates the viewer and evaluates the age, entitlement, territory and source-rights records. Denials return HTTP 403. Missing adapter configuration or lookup failures return HTTP 503. Even when authorization passes, the endpoint returns `SIGNED_DELIVERY_NOT_CONFIGURED` until a signed delivery adapter exists. It does not return raw provider URLs or open playback.

The SQL remains a proposal and must be reviewed/applied to a disposable local Supabase database before any remote migration. No remote Supabase changes were made by this implementation.
