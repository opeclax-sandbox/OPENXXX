# Managed ingestion and transcoding

Managed mode is not implemented yet. The intended pipeline is:

1. Admin submits an authorized source and rights evidence.
2. API verifies `canDownload` and `canStore` independently.
3. API creates an idempotent ingestion job and enqueues it.
4. Isolated worker fetches the source through controlled egress, validates content type/size/checksum and stages it on bounded worker storage.
5. FFmpeg creates adaptive HLS renditions and thumbnails.
6. Worker uploads playlist and segments to a private R2 bucket.
7. API records asset metadata, checksums, renditions and job outcome.
8. Playback API issues short-lived signed access after viewer and rights checks.

Operational requirements: concurrency limits, job leases, retry backoff, dead-letter queue, cancellation, checksum dedupe, storage lifecycle and cleanup of failed temporary files.

R2 is storage only. FFmpeg runs outside Workers in a separate compute environment. Do not enable ingestion or create paid infrastructure until budget and resource configuration are explicitly approved.
