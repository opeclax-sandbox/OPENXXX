# Operations and test plan

## Implemented in this foundation

- Node.js HTTP service.
- Health endpoint.
- Source Registry and basic catalog publication gate.
- Exact-host HTTPS URL validation for direct sources.
- Fail-closed playback endpoint.
- Unit tests for URL validation.

## Required before production

- Auth/JWT validation, age-assurance provider and entitlement adapter.
- Rights evidence workflow and territory enforcement.
- Provider health checks, timeouts, circuit breaker and failover.
- DNS/IP/IPv6-safe egress and redirect validation.
- Supabase schema/RLS audit and migration plan.
- Durable ingestion queue and external FFmpeg worker.
- Private R2 bucket, signed access, lifecycle and cost limits.
- Integration tests against authorized sample HLS/MP4 assets.
- Load, latency, failure, abuse and security tests.
- HXX and ClipViet player integration tests.

## Smoke test

```sh
npm install
npm run typecheck
npm test
npm run dev
curl -i http://127.0.0.1:8787/health
```

Expected health response: HTTP 200 with `status=ok`. Playback currently returns HTTP 503 by design.
