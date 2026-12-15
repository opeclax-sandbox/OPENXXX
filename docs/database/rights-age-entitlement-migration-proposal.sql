-- OPENXXX rights, age assurance, entitlement and provider event schema.
-- Generated for local validation first. Do not apply to production until reviewed.

begin;

create table if not exists public.viewer_age_assurance (
  id uuid primary key default gen_random_uuid(),
  viewer_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (length(trim(provider)) > 0),
  status text not null default 'pending'
    check (status in ('pending', 'verified', 'expired', 'revoked', 'rejected')),
  proof_reference_hash text,
  country_code text,
  verified_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint viewer_age_assurance_country_code_chk
    check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  constraint viewer_age_assurance_verified_fields_chk
    check (status <> 'verified' or (
      proof_reference_hash is not null
      and proof_reference_hash ~ '^[a-f0-9]{64} is not null
      and expires_at is not null
      and expires_at > verified_at
      and country_code is not null
    ))
);

create unique index if not exists viewer_age_assurance_provider_viewer_uidx
  on public.viewer_age_assurance (viewer_id, provider);
create index if not exists viewer_age_assurance_lookup_idx
  on public.viewer_age_assurance (viewer_id, status, expires_at desc);

create table if not exists public.viewer_entitlements (
  id uuid primary key default gen_random_uuid(),
  viewer_id uuid not null references auth.users(id) on delete cascade,
  content_id text not null check (length(trim(content_id)) > 0),
  entitlement_code text not null check (length(trim(entitlement_code)) > 0),
  status text not null default 'pending'
    check (status in ('pending', 'active', 'expired', 'revoked')),
  issuer text not null check (length(trim(issuer)) > 0),
  external_reference_hash text,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint viewer_entitlements_window_chk
    check (ends_at is null or ends_at > starts_at)
);

create unique index if not exists viewer_entitlements_identity_uidx
  on public.viewer_entitlements (viewer_id, content_id, entitlement_code, issuer);
create index if not exists viewer_entitlements_lookup_idx
  on public.viewer_entitlements (viewer_id, content_id, status, starts_at, ends_at);

create table if not exists public.source_rights_grants (
  id uuid primary key default gen_random_uuid(),
  catalog_id uuid not null references public.hxx_source_catalog(id) on delete restrict,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'revoked', 'expired')),
  can_stream boolean not null default false,
  can_download boolean not null default false,
  can_store boolean not null default false,
  territory_allowlist text[] not null default '{}',
  rights_holder text,
  license_reference text,
  evidence_uri text,
  approved_by uuid references auth.users(id) on delete restrict,
  approved_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint source_rights_grants_territories_chk
    check (array_position(territory_allowlist, null) is null),
  constraint source_rights_grants_approval_evidence_chk
    check (status <> 'approved' or (
      cardinality(territory_allowlist) > 0
      and (can_stream or can_download or can_store)
      and nullif(trim(rights_holder), '') is not null
      and nullif(trim(license_reference), '') is not null
      and nullif(trim(evidence_uri), '') is not null
      and approved_by is not null
      and approved_at is not null
    )),
  constraint source_rights_grants_expiry_chk
    check (expires_at is null or approved_at is null or expires_at > approved_at)
);

create index if not exists source_rights_grants_catalog_idx
  on public.source_rights_grants (catalog_id, status, expires_at desc);

-- Yoti session mapping uses a random reference ID, never a viewer's email or name.
create table if not exists public.age_assurance_sessions (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (length(trim(provider)) > 0),
  provider_session_id text not null unique,
  reference_id text not null unique,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  status text not null default 'pending'
    check (status in ('pending', 'verified', 'expired', 'revoked', 'rejected')),
  sequence_number integer not null default 0 check (sequence_number >= 0),
  provider_expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists age_assurance_sessions_viewer_idx
  on public.age_assurance_sessions (viewer_id, status, provider_expires_at);

-- Store event metadata only; raw provider payloads are never retained.
create table if not exists public.provider_webhook_events (
  provider text not null check (length(trim(provider)) > 0),
  event_id text not null check (length(trim(event_id)) > 0),
  event_type text not null check (event_type in ('age_assurance', 'entitlement')),
  payload_hash text not null check (payload_hash ~ '^[a-f0-9]{64}$'),
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  primary key (provider, event_id)
);
create index if not exists provider_webhook_events_received_idx
  on public.provider_webhook_events (received_at desc);

-- Managed objects are created only after a separate can_store grant and ingestion review.
create table if not exists public.managed_media_objects (
  id uuid primary key default gen_random_uuid(),
  catalog_id uuid not null unique references public.hxx_source_catalog(id) on delete restrict,
  object_key text not null unique check (length(trim(object_key)) > 0),
  protocol text not null check (protocol in ('mp4', 'hls')),
  status text not null default 'pending'
    check (status in ('pending', 'ready', 'failed', 'blocked')),
  content_type text not null,
  checksum_sha256 text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint managed_media_objects_checksum_chk
    check (checksum_sha256 is null or checksum_sha256 ~ '^[a-f0-9]{64}
alter table public.viewer_age_assurance enable row level security;
alter table public.viewer_entitlements enable row level security;
alter table public.source_rights_grants enable row level security;
alter table public.age_assurance_sessions enable row level security;
alter table public.provider_webhook_events enable row level security;
alter table public.managed_media_objects enable row level security;

revoke all on table public.viewer_age_assurance from public, anon, authenticated;
revoke all on table public.viewer_entitlements from public, anon, authenticated;
revoke all on table public.source_rights_grants from public, anon, authenticated;
revoke all on table public.age_assurance_sessions from public, anon, authenticated;
revoke all on table public.provider_webhook_events from public, anon, authenticated;
revoke all on table public.managed_media_objects from public, anon, authenticated;

grant select, insert, update, delete on table public.viewer_age_assurance to service_role;
grant select, insert, update, delete on table public.viewer_entitlements to service_role;
grant select, insert, update, delete on table public.source_rights_grants to service_role;
grant select, insert, update, delete on table public.age_assurance_sessions to service_role;
grant select, insert, update, delete on table public.provider_webhook_events to service_role;
grant select, insert, update, delete on table public.managed_media_objects to service_role;

commit;

      and verified_at is not null
      and expires_at is not null
      and expires_at > verified_at
      and country_code is not null
    ))
);

create unique index if not exists viewer_age_assurance_provider_viewer_uidx
  on public.viewer_age_assurance (viewer_id, provider);
create index if not exists viewer_age_assurance_lookup_idx
  on public.viewer_age_assurance (viewer_id, status, expires_at desc);

create table if not exists public.viewer_entitlements (
  id uuid primary key default gen_random_uuid(),
  viewer_id uuid not null references auth.users(id) on delete cascade,
  content_id text not null check (length(trim(content_id)) > 0),
  entitlement_code text not null check (length(trim(entitlement_code)) > 0),
  status text not null default 'pending'
    check (status in ('pending', 'active', 'expired', 'revoked')),
  issuer text not null check (length(trim(issuer)) > 0),
  external_reference_hash text,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint viewer_entitlements_window_chk
    check (ends_at is null or ends_at > starts_at)
);

create unique index if not exists viewer_entitlements_identity_uidx
  on public.viewer_entitlements (viewer_id, content_id, entitlement_code, issuer);
create index if not exists viewer_entitlements_lookup_idx
  on public.viewer_entitlements (viewer_id, content_id, status, starts_at, ends_at);

create table if not exists public.source_rights_grants (
  id uuid primary key default gen_random_uuid(),
  catalog_id uuid not null references public.hxx_source_catalog(id) on delete restrict,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'revoked', 'expired')),
  can_stream boolean not null default false,
  can_download boolean not null default false,
  can_store boolean not null default false,
  territory_allowlist text[] not null default '{}',
  rights_holder text,
  license_reference text,
  evidence_uri text,
  approved_by uuid references auth.users(id) on delete restrict,
  approved_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint source_rights_grants_territories_chk
    check (array_position(territory_allowlist, null) is null),
  constraint source_rights_grants_approval_evidence_chk
    check (status <> 'approved' or (
      cardinality(territory_allowlist) > 0
      and (can_stream or can_download or can_store)
      and nullif(trim(rights_holder), '') is not null
      and nullif(trim(license_reference), '') is not null
      and nullif(trim(evidence_uri), '') is not null
      and approved_by is not null
      and approved_at is not null
    )),
  constraint source_rights_grants_expiry_chk
    check (expires_at is null or approved_at is null or expires_at > approved_at)
);

create index if not exists source_rights_grants_catalog_idx
  on public.source_rights_grants (catalog_id, status, expires_at desc);

-- Yoti session mapping uses a random reference ID, never a viewer's email or name.
create table if not exists public.age_assurance_sessions (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (length(trim(provider)) > 0),
  provider_session_id text not null unique,
  reference_id text not null unique,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  status text not null default 'pending'
    check (status in ('pending', 'verified', 'expired', 'revoked', 'rejected')),
  sequence_number integer not null default 0 check (sequence_number >= 0),
  provider_expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists age_assurance_sessions_viewer_idx
  on public.age_assurance_sessions (viewer_id, status, provider_expires_at);

-- Store event metadata only; raw provider payloads are never retained.
create table if not exists public.provider_webhook_events (
  provider text not null check (length(trim(provider)) > 0),
  event_id text not null check (length(trim(event_id)) > 0),
  event_type text not null check (event_type in ('age_assurance', 'entitlement')),
  payload_hash text not null check (payload_hash ~ '^[a-f0-9]{64}$'),
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  primary key (provider, event_id)
);
create index if not exists provider_webhook_events_received_idx
  on public.provider_webhook_events (received_at desc);

alter table public.viewer_age_assurance enable row level security;
alter table public.viewer_entitlements enable row level security;
alter table public.source_rights_grants enable row level security;
alter table public.age_assurance_sessions enable row level security;
alter table public.provider_webhook_events enable row level security;

revoke all on table public.viewer_age_assurance from public, anon, authenticated;
revoke all on table public.viewer_entitlements from public, anon, authenticated;
revoke all on table public.source_rights_grants from public, anon, authenticated;
revoke all on table public.age_assurance_sessions from public, anon, authenticated;
revoke all on table public.provider_webhook_events from public, anon, authenticated;

grant select, insert, update, delete on table public.viewer_age_assurance to service_role;
grant select, insert, update, delete on table public.viewer_entitlements to service_role;
grant select, insert, update, delete on table public.source_rights_grants to service_role;
grant select, insert, update, delete on table public.age_assurance_sessions to service_role;
grant select, insert, update, delete on table public.provider_webhook_events to service_role;

commit;
)
);
create index if not exists managed_media_objects_status_idx
  on public.managed_media_objects (status, updated_at desc);

alter table public.viewer_age_assurance enable row level security;
alter table public.viewer_entitlements enable row level security;
alter table public.source_rights_grants enable row level security;
alter table public.age_assurance_sessions enable row level security;
alter table public.provider_webhook_events enable row level security;

revoke all on table public.viewer_age_assurance from public, anon, authenticated;
revoke all on table public.viewer_entitlements from public, anon, authenticated;
revoke all on table public.source_rights_grants from public, anon, authenticated;
revoke all on table public.age_assurance_sessions from public, anon, authenticated;
revoke all on table public.provider_webhook_events from public, anon, authenticated;

grant select, insert, update, delete on table public.viewer_age_assurance to service_role;
grant select, insert, update, delete on table public.viewer_entitlements to service_role;
grant select, insert, update, delete on table public.source_rights_grants to service_role;
grant select, insert, update, delete on table public.age_assurance_sessions to service_role;
grant select, insert, update, delete on table public.provider_webhook_events to service_role;

commit;

      and verified_at is not null
      and expires_at is not null
      and expires_at > verified_at
      and country_code is not null
    ))
);

create unique index if not exists viewer_age_assurance_provider_viewer_uidx
  on public.viewer_age_assurance (viewer_id, provider);
create index if not exists viewer_age_assurance_lookup_idx
  on public.viewer_age_assurance (viewer_id, status, expires_at desc);

create table if not exists public.viewer_entitlements (
  id uuid primary key default gen_random_uuid(),
  viewer_id uuid not null references auth.users(id) on delete cascade,
  content_id text not null check (length(trim(content_id)) > 0),
  entitlement_code text not null check (length(trim(entitlement_code)) > 0),
  status text not null default 'pending'
    check (status in ('pending', 'active', 'expired', 'revoked')),
  issuer text not null check (length(trim(issuer)) > 0),
  external_reference_hash text,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint viewer_entitlements_window_chk
    check (ends_at is null or ends_at > starts_at)
);

create unique index if not exists viewer_entitlements_identity_uidx
  on public.viewer_entitlements (viewer_id, content_id, entitlement_code, issuer);
create index if not exists viewer_entitlements_lookup_idx
  on public.viewer_entitlements (viewer_id, content_id, status, starts_at, ends_at);

create table if not exists public.source_rights_grants (
  id uuid primary key default gen_random_uuid(),
  catalog_id uuid not null references public.hxx_source_catalog(id) on delete restrict,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'revoked', 'expired')),
  can_stream boolean not null default false,
  can_download boolean not null default false,
  can_store boolean not null default false,
  territory_allowlist text[] not null default '{}',
  rights_holder text,
  license_reference text,
  evidence_uri text,
  approved_by uuid references auth.users(id) on delete restrict,
  approved_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint source_rights_grants_territories_chk
    check (array_position(territory_allowlist, null) is null),
  constraint source_rights_grants_approval_evidence_chk
    check (status <> 'approved' or (
      cardinality(territory_allowlist) > 0
      and (can_stream or can_download or can_store)
      and nullif(trim(rights_holder), '') is not null
      and nullif(trim(license_reference), '') is not null
      and nullif(trim(evidence_uri), '') is not null
      and approved_by is not null
      and approved_at is not null
    )),
  constraint source_rights_grants_expiry_chk
    check (expires_at is null or approved_at is null or expires_at > approved_at)
);

create index if not exists source_rights_grants_catalog_idx
  on public.source_rights_grants (catalog_id, status, expires_at desc);

-- Yoti session mapping uses a random reference ID, never a viewer's email or name.
create table if not exists public.age_assurance_sessions (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (length(trim(provider)) > 0),
  provider_session_id text not null unique,
  reference_id text not null unique,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  status text not null default 'pending'
    check (status in ('pending', 'verified', 'expired', 'revoked', 'rejected')),
  sequence_number integer not null default 0 check (sequence_number >= 0),
  provider_expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists age_assurance_sessions_viewer_idx
  on public.age_assurance_sessions (viewer_id, status, provider_expires_at);

-- Store event metadata only; raw provider payloads are never retained.
create table if not exists public.provider_webhook_events (
  provider text not null check (length(trim(provider)) > 0),
  event_id text not null check (length(trim(event_id)) > 0),
  event_type text not null check (event_type in ('age_assurance', 'entitlement')),
  payload_hash text not null check (payload_hash ~ '^[a-f0-9]{64}$'),
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  primary key (provider, event_id)
);
create index if not exists provider_webhook_events_received_idx
  on public.provider_webhook_events (received_at desc);

alter table public.viewer_age_assurance enable row level security;
alter table public.viewer_entitlements enable row level security;
alter table public.source_rights_grants enable row level security;
alter table public.age_assurance_sessions enable row level security;
alter table public.provider_webhook_events enable row level security;

revoke all on table public.viewer_age_assurance from public, anon, authenticated;
revoke all on table public.viewer_entitlements from public, anon, authenticated;
revoke all on table public.source_rights_grants from public, anon, authenticated;
revoke all on table public.age_assurance_sessions from public, anon, authenticated;
revoke all on table public.provider_webhook_events from public, anon, authenticated;

grant select, insert, update, delete on table public.viewer_age_assurance to service_role;
grant select, insert, update, delete on table public.viewer_entitlements to service_role;
grant select, insert, update, delete on table public.source_rights_grants to service_role;
grant select, insert, update, delete on table public.age_assurance_sessions to service_role;
grant select, insert, update, delete on table public.provider_webhook_events to service_role;

commit;
