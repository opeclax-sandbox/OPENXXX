# Operations and test plan

## Implemented in this branch

- Node.js HTTP service and health endpoint.
- Source Registry and basic catalog publication gate.
- Exact-host HTTPS URL validation baseline for direct sources.
- Server-side Supabase REST client using a publishable key plus viewer access token; no service-role key.
- Supabase source mapping for published, approved-stream catalog rows.
- Fail-closed viewer policy interfaces for authentication, age assurance, entitlement and territory.
- Rights-gated managed-ingestion worker orchestration contract.
- Unit tests for direct URL validation, playback policy and ingestion rights gates.

## Known integration limits

- The connected Supabase schema exposes performer age/consent review flags, not viewer age assurance.
- No verified viewer-entitlement table/provider was found. Default age and entitlement providers deny access.
- The current source catalog does not expose separate `can_download` and `can_store` grants. The Supabase adapter therefore sets both to false and managed ingestion is blocked.
- The worker is an orchestration contract only. No downloader, FFmpeg process, durable queue or object-storage adapter is enabled.
- No R2 bucket, paid compute, or paid service has been created.
- Supabase changelog index could not be retrieved during this pass; confirm current SDK/API guidance before adding a Supabase SDK dependency.

## Required before production

- Integrate a verified age-assurance provider and entitlement source.
- Model and review independent stream/download/store rights, evidence, territory and expiry.
- Provider health checks, timeouts, circuit breaker and failover.
- DNS/IP/IPv6-safe egress, redirect revalidation and pinned outbound networking.
- Durable ingestion queue and isolated FFmpeg worker with bounded temporary storage.
- Private object storage, signed access, lifecycle and explicit cost limits.
- Integration tests against authorized sample HLS/MP4 assets.
- Load, latency, failure, abuse and security tests.
- HXX and ClipViet player integration tests.

## Smoke test

```sh
npm install
npm run typecheck
npm test
npm run build
npm run dev
curl -i http://127.0.0.1:8787/health
```

Expected health response: HTTP 200 with `status=ok`. Playback currently returns HTTP 503 until all required viewer and rights adapters are configured.
