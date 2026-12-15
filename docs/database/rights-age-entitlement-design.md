# Rights, age assurance and entitlement schema proposal

**Status:** design only. The SQL proposal is not applied to the connected Supabase project.

## Why this is separate

The existing `hxx_source_catalog` table contains a single stream-rights status and performer review flags. It does not model independent download/storage grants, verified viewer age, or per-content viewer entitlement. The proposal adds three independent records without altering existing catalog rows or current production functions.

## Tables

- `viewer_age_assurance`: normalized result from an external age-assurance provider. Stores provider, status, country code, timestamps and a one-way proof reference hash. It must not store date of birth, identity scans, face images, biometric templates or raw provider payloads.
- `viewer_entitlements`: per-viewer, per-content entitlement with issuer, status and validity window.
- `source_rights_grants`: per-catalog-source grants for stream, download and storage independently, with territory, rights holder, license reference, evidence URI, reviewer and expiry.

## Access model

- RLS is enabled on every table.
- `anon` and `authenticated` receive no table privileges. A browser client cannot self-assert age, create entitlements or change rights.
- Only a trusted server-side integration using the Supabase service role may read/write these tables. Never place its key in frontend code, public build variables, or this repository.
- Existing user bearer tokens must still be validated with Supabase Auth before a server-side authorization lookup.
- The service role is a privileged boundary; restrict it to the server, redact credentials, and avoid logging provider payloads.

## Playback decision

Allow only when all conditions hold:
1. Supabase Auth confirms a non-anonymous viewer identity.
2. A current age-assurance record is `verified`, unexpired and not revoked.
3. An active entitlement exists for this exact content ID and current time.
4. A source-rights grant is `approved`, unexpired and explicitly allows streaming in the viewer's territory. An empty territory list denies playback; use an explicit country list or an explicit `*` grant only when the license truly permits worldwide distribution.
5. The viewer's country is known and allowed when the grant has a territory allowlist.
6. The selected source is published and its performer age/consent checks and rights evidence are complete.

Missing, stale, malformed or unavailable data means deny. Do not infer age from date-of-birth claims, profile fields, user metadata or a checkbox. Do not infer entitlement from login.

## Managed ingestion decision

Ingestion requires a separate approved grant with `can_download = true` AND `can_store = true`, plus rights holder, license reference, evidence, reviewer and non-expired approval. A stream-only license must never be treated as permission to download or store.

## Provider integration boundary

No age-assurance vendor or entitlement issuer has been selected in this change. The application should consume normalized, signed/server-verified provider outcomes through adapters. It must not accept a browser-supplied `verified=true` value. Provider webhooks need signature verification, replay protection, idempotency and audit logging before they can write these tables.

## Rollout

1. Generate the timestamped migration using `supabase migration new add_rights_age_entitlement_controls`.
2. Review the final migration against the linked project's migration history and existing RLS/grants.
3. Apply only to a disposable local database first; run SQL tests and Supabase security advisors.
4. Integrate a real age-assurance provider and entitlement issuer on the server.
5. Run authorized test cases for verified, expired, revoked, missing and wrong-territory states.
6. Enable playback only after all gates and the signed playback resolver are implemented.

No remote schema changes, production data writes, paid provider subscriptions or storage provisioning are included.
