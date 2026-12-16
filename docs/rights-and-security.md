# Rights and security policy

A source is playable only when `status=approved`, `canStream=true`, territory rules pass and the viewer is authenticated, age-assured and entitled.

Managed ingestion additionally requires both `canDownload=true` and `canStore=true`, with documented evidence, scope, territory and expiry. A streaming grant does not imply download or storage rights.

Required production controls:
- Record rights evidence, reviewer, review timestamp, territory and expiry.
- Keep unreviewed imports hidden.
- Apply age assurance before issuing playback.
- Keep provider secrets in a secret manager; rotate credentials.
- Use exact provider host allowlists and SSRF-safe egress.
- Rate-limit catalog and playback endpoints.
- Issue short-lived, asset-scoped signed playback grants.
- Audit admin changes, rights decisions, ingestion and playback authorization.
- Provide takedown/disable controls and invalidate cached grants.
- Do not log full signed URLs or tokens.
