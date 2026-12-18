-- Baseline for the existing HXX source-catalog relation referenced by OPENXXX.
-- Shape observed from the connected HC.Clip Supabase schema on 2026-12-16.
-- On an existing database the IF NOT EXISTS guard preserves the existing table and data.
-- This baseline intentionally does not recreate HC.Clip's private policies/functions/triggers.

begin;

create table if not exists public.hxx_source_catalog (
  id uuid primary key default gen_random_uuid(),
  source_id text not null,
  external_id text not null,
  title text not null,
  description text not null default '',
  category text not null default '',
  release_year integer,
  duration_seconds integer,
  view_count bigint not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  rights_status text not null default 'pending_review'
    check (rights_status in ('pending_review', 'approved_metadata', 'approved_stream', 'rejected')),
  publication_status text not null default 'hidden'
    check (publication_status in ('hidden', 'published')),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  poster_url text,
  playback_url text,
  source_updated_at timestamptz,
  rights_holder text,
  license_reference text,
  rights_evidence_url text,
  rights_expires_at timestamptz,
  performer_age_verified boolean not null default false,
  performer_consent_verified boolean not null default false,
  reviewed_at timestamptz,
  reviewed_by text,
  search_document tsvector,
  constraint hxx_source_catalog_source_external_uidx unique (source_id, external_id),
  constraint hxx_source_catalog_approved_evidence_chk check (
    rights_status not in ('approved_metadata', 'approved_stream')
    or (
      nullif(trim(rights_holder), '') is not null
      and nullif(trim(license_reference), '') is not null
      and rights_evidence_url is not null
      and rights_evidence_url ~* '^https://'
      and performer_age_verified = true
      and performer_consent_verified = true
    )
  ),
  constraint hxx_source_catalog_approved_stream_url_chk check (
    rights_status <> 'approved_stream'
    or nullif(trim(playback_url), '') is not null
  )
);

alter table public.hxx_source_catalog enable row level security;

commit;
