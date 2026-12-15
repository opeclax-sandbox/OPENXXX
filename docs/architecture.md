# Architecture

## Logical flow

1. Provider adapters normalize upstream metadata into Source Registry records.
2. Catalog Aggregator deduplicates canonical video/episode IDs and exposes only reviewed, publishable catalog entries.
3. Playback API authenticates a viewer and checks age assurance, entitlement, territory and source rights.
4. Direct Resolver selects a healthy provider source and returns a short-lived playback grant.
5. Managed ingestion accepts only sources with explicit `canDownload` and `canStore` authorization, then queues an external FFmpeg job.
6. FFmpeg packages HLS renditions; the worker uploads manifests and segments to private R2 storage.
7. HXX and ClipViet consume the same versioned playback contract.

## Trust boundaries

- Provider URLs are untrusted input. Exact hostname allowlisting is a baseline only; production egress must resolve DNS, reject private/reserved IPv4 and IPv6 ranges, pin validated addresses and revalidate redirects to mitigate DNS rebinding and SSRF.
- Do not proxy arbitrary URLs. Do not follow redirects unless each hop is independently validated.
- Never expose origin credentials or permanent object-store URLs to clients.
- The playback API must fail closed when auth, age assurance, entitlement or rights data is unavailable.
- Streaming, downloading and storage permissions are independent.

## Infrastructure

- API: stateless Node service or Cloudflare Worker gateway.
- Metadata/auth/jobs: existing Supabase project only after schema and RLS review.
- Queue: durable queue with idempotency keys, bounded retries and dead-letter handling.
- Media: private Cloudflare R2 bucket.
- Transcoding: separate FFmpeg worker/container; not Cloudflare Workers and not ephemeral API disk.
- Delivery: signed short-lived HLS access, token scope bound to asset and expiry.

No infrastructure is provisioned by this repository commit.
