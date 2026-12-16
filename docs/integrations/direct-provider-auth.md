# Direct provider authentication inventory

Observed active sample HLS URLs in the connected HC.Clip database (2026-12-16):

| Host | Observed URL | Classification | Authentication decision |
|---|---|---|---|
| `test-streams.mux.dev` | `/x36xhzz/x36xhzz.m3u8` | Public Mux test/demo stream | No account-owned Mux Playback ID is present. Do not issue a Mux token for this host. |
| `demo.unified-streaming.com` | `/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8` | Unified Streaming public reference/demo origin | Demo page publishes reference streams. Authentication depends on a customer-managed Unified Origin deployment and its configured authentication method; no customer origin or credentials are identified. |
| `bitdash-a.akamaihd.net` | `/content/sintel/hls/playlist.m3u8` | Bitmovin sample asset delivered from Akamai CDN hostname | This is a public sample asset, not evidence of an OPENXXX-owned Akamai Adaptive Media Delivery property. Do not mint an Akamai token against this public sample host. |

## Implemented: Mux signed playback

The Mux signer supports only HTTPS URLs on `stream.mux.com/{PLAYBACK_ID}.m3u8`, which is the Mux signed Playback ID format. It generates RS256 JWTs with `sub` (Playback ID), `aud=v`, `exp`, and `kid`, and optionally a playback restriction ID. The token is attached only as the `token` query parameter. The signer rejects the observed `test-streams.mux.dev` demo URL by design.

Configure server-only secrets:
- `MUX_SIGNING_KEY_ID`
- `MUX_PRIVATE_KEY_PEM`
- optional `MUX_PLAYBACK_TTL_SECONDS` (60-86400; default 3600)
- optional `MUX_PLAYBACK_RESTRICTION_ID`

The source must be an account-owned Mux signed Playback ID. A public Playback ID cannot be made private merely by appending a token. The signing key must be generated in the correct Mux environment and stored in the server secret manager.

## Not implemented: Akamai and Unified Streaming customer signers

Akamai Adaptive Media Delivery Segmented Media Protection uses an account-configured token authentication policy, a shared secret, a URL/ACL scope and expiry. The CDN can exchange an access token for a session token and propagate that token to HLS segments. The exact property hostname, token version, policy and secret must come from the customer's Akamai configuration. The public Bitmovin sample URL is not sufficient evidence to configure any of these values.

Unified Origin exposes authentication and DRM features, but the demo hostname alone does not identify which authentication module, token format, signing key or origin policy applies to a customer's deployment. Do not assume a generic HMAC query parameter.

## Required inputs before enabling provider signers

For each owned provider source, record: provider account/tenant, canonical playback identifier, exact production hostname, playback policy, official authentication mode, key identifier, secret/key storage location, token lifetime, optional referrer/IP restrictions, and rights grant. Store secrets in GitHub Actions or deployment secret storage, never in repository files or database URLs.

Until those values are verified, direct playback stays fail-closed. Public test streams are suitable for player smoke tests only; they do not prove ownership, rights, private delivery, or successful signed playback.
