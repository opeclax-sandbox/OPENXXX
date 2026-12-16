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
- Delivery: MP4 uses short-lived R2 presigned GET URLs; HLS uses a gateway capability token bound to the object key, asset-directory prefix, viewer reference and expiry. The gateway rewrites relative playlist, variant, key and segment URIs so every child request is signed and served through the same gateway.
- Direct provider signing: Mux RS256 signed Playback IDs are supported only for account-owned `stream.mux.com/{PLAYBACK_ID}.m3u8` sources. Public demo URLs are rejected. Akamai and Unified Streaming require their customer-specific property/origin authentication configuration before a signer can be enabled.

No infrastructure is provisioned by this repository commit.

## HLS gateway limitations

- HLS object keys and every playlist reference are constrained to the same asset directory; absolute URLs, query-bearing references, encoded paths and traversal are rejected.
- Manifest rewriting is limited to playlists up to 2 MB. Segment requests are streamed from R2 and HTTP byte ranges are forwarded.
- HLS token URLs are bearer capabilities. Keep their lifetime bounded, never log them, and keep the token HMAC secret separate from R2 credentials.
- DRM license/key systems, external key servers, cross-origin segment hosts, low-latency HLS, live playlists and unusual URI schemes are not supported by this gateway. Those require separate integrations and tests.
- Production player integration must configure exact CORS origins for HXX and ClipViet, and verify token lifetime against the longest permitted VOD duration before enabling playback.
