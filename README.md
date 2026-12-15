# OPENXXX

Hybrid VOD platform foundation for HXX and ClipViet.

**Current stage:** architecture and API foundation. This repository does not yet ingest, transcode, store, or serve production video. No provider credentials, signing secrets, or media URLs belong in this public repository.

## Platform modes

- **Direct streaming:** resolve an authorized provider source to an HLS or MP4 playback target.
- **Managed storage:** accept only media with explicit storage/redistribution rights, enqueue an ingestion job, transcode with an external FFmpeg worker, and store HLS output in a private object bucket.
- **Shared playback API:** authenticate the viewer, verify age assurance, entitlement and rights, then issue a short-lived playback response.

Live TV is out of scope.

## Repository layout

- `src/domain`: domain contracts and rights model.
- `src/services`: source registry, catalog aggregation and direct resolver.
- `src/http`: HTTP API and security boundary.
- `docs/`: architecture, API and operational contracts.
- `openapi/openapi.yaml`: initial API description.

## Local development

Requires Node.js 22+.

```sh
npm install
npm run typecheck
npm test
npm run dev
```

The default server exposes `GET /health` and a synthetic, non-playable catalog record. Playback is denied unless an application supplies real authentication, age-assurance, entitlement and rights adapters. This is intentional fail-closed behavior.

## Deployment boundary

R2 is object storage, not a transcoder. Run FFmpeg in a separate controlled worker/container. Use a private R2 bucket, short-lived signed URLs, a durable queue, idempotent jobs, retries and a dead-letter path. Do not use ephemeral web-service disk as durable media storage.

Before production, configure DNS/IP-safe provider egress, rate limits, observability, secret management, signed playback, migrations and end-to-end tests with authorized sample media.

## Rights and licensing

Streaming, downloading and storing are separate permissions. Never infer one from another. Pending catalog imports are not authorization to publish. Review source licenses before copying or adapting code from other repositories; in particular, review GPL-2.0 obligations before reusing HC.Clip code.


## Yoti age-assurance sandbox configuration

The Node.js service supports the Yoti OAuth private key in either documented form:

- `YOTI_KEY`: the complete PEM text stored as a secret environment variable. If entering it as a single line, preserve PEM line breaks as literal `\\n`; the application normalizes them.
- `YOTI_KEY_FILE_PATH`: path to a PEM file mounted into the service/container. The file must be readable by the application process.

Set `YOTI_SDK_ID` from the matching Yoti Sandbox application. `YOTI_KEY` takes precedence when both key inputs are set. `YOTI_PRIVATE_KEY_PEM` is retained only as a backwards-compatible alias. Do not commit PEM files or private-key values.

The age-assurance webhook verification key is separate from the OAuth private key. Keep `YOTI_AGE_ASSURANCE_PUBLIC_KEY_PEM` and `YOTI_NOTIFICATION_URL` configured independently. Sandbox configuration does not authorize production traffic.


### Temporary Yoti OAuth diagnostic

On the sandbox branch only, `POST /internal/yoti/oauth-check` verifies that the configured Yoti OAuth credentials can obtain a token. It requires `Authorization: Bearer <YOTI_OAUTH_DIAGNOSTIC_TOKEN>`, and the token is never included in the response. Success returns only `{ ok: true, provider: "yoti", environment: "sandbox", check: "oauth_token_acquired" }`; failures return generic error codes. This route does not create an age-assurance session. Leave the diagnostic token unset to keep the route disabled (404), and remove the temporary route after validation.
