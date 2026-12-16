# OPENXXX zero-cost development policy

**Status:** development guardrails for review; this document does not authorize production rollout.

## Hard cost boundary

This repository must remain usable without requiring the owner to pay for a service or enable a usage-billed integration.

- Use GitHub-hosted standard runners only while this repository is public and the applicable public-repository allowance remains in force.
- Run deterministic checks only: dependency installation, TypeScript typecheck, unit tests, build, and isolated local database validation.
- Do not invoke GitHub Agentic Workflows, Copilot/Codex inference, hosted model APIs, paid APIs, paid trials, or any workflow that can incur inference charges.
- Do not add billing methods, upgrade plans, provision paid infrastructure, or enable auto-scaling resources.
- Do not treat a free-tier allowance as a guarantee of zero cost after quotas or policy changes. Stop before enabling a service if its billing exposure cannot be ruled out.

## Workflow policy

The active workflow set for this branch is limited to:

- `.github/workflows/ci.yml`: deterministic Node.js checks.
- `.github/workflows/supabase-local.yml`: isolated local Supabase migration and database lint checks.

The compiled Agentic Workflow files `ci-doctor.lock.yml` and `pr-fix.lock.yml` are intentionally removed from `.github/workflows/` so GitHub Actions cannot discover and run them as repository workflows.

Their `.md` source specifications are retained as historical references only. Do not compile them back into active workflow files or dispatch them unless the owner first approves a verified no-charge inference entitlement. A configured AIC limit, economy router, or `copilot-requests: none` setting is not proof that inference is free.

## Dependency installation

The project currently has no committed `package-lock.json`. Until a lockfile is generated and reviewed in a controlled environment, CI must not switch to `npm ci`, because that command requires a lockfile. The existing `npm install --no-audit --no-fund` step is retained for now. Do not claim dependency resolution is fully reproducible until a lockfile is committed.

## Provider and media integrations remain disabled

- Yoti credentials, account onboarding, OAuth token issuance, and live webhook delivery are not enabled.
- Cloudflare R2 credentials, buckets, and signed delivery are not enabled.
- FFmpeg workers, managed ingestion, HLS delivery, and direct-provider playback are not enabled.
- No production Supabase project is linked or migrated by these workflows.
- Missing age assurance, entitlement, territory, rights, or storage authorization must continue to fail closed. Do not replace age assurance with a self-attestation checkbox.
- Do not ingest or serve media unless lawful rights, consent, and adult status have been established through an appropriate compliant process.

## Required review checks

1. Confirm only the two deterministic workflows are present as active YAML workflows.
2. Confirm no workflow contains a model-inference action, Copilot token dependency, or paid service provisioning step.
3. Confirm `npm run typecheck`, `npm test`, and `npm run build` pass in CI.
4. Confirm Supabase local stack starts, migrations apply, migration history is readable, and database lint reports no errors.
5. Confirm production Supabase, Yoti, R2, payment providers, and media workers remain untouched.
6. Confirm this change is reviewed in a pull request and is not auto-merged or deployed.

## Scope and rollback

This policy is applied on `feature/zero-cost-ci` only. The pull request targets `feature/vod-platform-foundation`, not `main`. No production deployment is part of this change.

To restore the archived Agentic Workflow definitions later, first review their billing model and obtain explicit approval for any inference cost. Reintroducing the compiled lock files into `.github/workflows/` is a separate change and must not happen implicitly.
