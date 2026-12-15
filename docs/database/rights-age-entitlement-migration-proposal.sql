-- PROPOSAL ONLY — not applied to Supabase.
-- Generate the final timestamped migration with:
--   supabase migration new add_rights_age_entitlement_controls
-- Review against the linked project's migration history before deployment.

begin;

create table if not exists public.viewer_age_assurance (
  id uuid primary key default gen_random_uuid(),
  viewer_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  status text not null default 'pending'
    check (status in ('pending', 'verified', 'expired', 'revoked', 'rejected')),
  -- Store a one-way hash/reference only. Never store DOB, ID scans, face images,
  -- raw provider payloads, or biometric templates in this table.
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
      proof_reference_hash ~ '^[a-f0-9]{64}      and verified_at is not null
      and expires_at is not null
      and expires_at > verified_at
      and country_code is not null
    ))
);

create index if not exists viewer_age_assurance_lookup_idx
  on public.viewer_age_assurance (viewer_id, status, expires_at desc);

create table if not exists public.viewer_entitlements (
  id uuid primary key default gen_random_uuid(),
  viewer_id uuid not null references auth.users(id) on delete cascade,
  content_id text not null,
  entitlement_code text not null,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'expired', 'revoked')),
  issuer text not null,
  external_reference_hash text,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint viewer_entitlements_window_chk
    check (ends_at is null or ends_at > starts_at)
);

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
      and rights_holder is not null
      and license_reference is not null
      and evidence_uri is not null
      and approved_by is not null
      and approved_at is not null
    )),
  constraint source_rights_grants_expiry_chk
    check (expires_at is null or approved_at is null or expires_at > approved_at)
);

create index if not exists source_rights_grants_catalog_idx
  on public.source_rights_grants (catalog_id, status, expires_at desc);

-- These are server-managed authorization records. End users must not write them.
alter table public.viewer_age_assurance enable row level security;
alter table public.viewer_entitlements enable row level security;
alter table public.source_rights_grants enable row level security;

revoke all on table public.viewer_age_assurance from public, anon, authenticated;
revoke all on table public.viewer_entitlements from public, anon, authenticated;
revoke all on table public.source_rights_grants from public, anon, authenticated;

grant select, insert, update, delete on table public.viewer_age_assurance to service_role;
grant select, insert, update, delete on table public.viewer_entitlements to service_role;
grant select, insert, update, delete on table public.source_rights_grants to service_role;

commit;

      and verified_at is not null
      and expires_at is not null
      and expires_at > verified_at
      and country_code is not null
    ))
);

create index if not exists viewer_age_assurance_lookup_idx
  on public.viewer_age_assurance (viewer_id, status, expires_at desc);

create table if not exists public.viewer_entitlements (
  id uuid primary key default gen_random_uuid(),
  viewer_id uuid not null references auth.users(id) on delete cascade,
  content_id text not null,
  entitlement_code text not null,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'expired', 'revoked')),
  issuer text not null,
  external_reference_hash text,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint viewer_entitlements_window_chk
    check (ends_at is null or ends_at > starts_at)
);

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
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint source_rights_grants_territories_chk
    check (array_position(territory_allowlist, null) is null),
  constraint source_rights_grants_approval_evidence_chk
    check (status <> 'approved' or (
      rights_holder is not null
      and license_reference is not null
      and evidence_uri is not null
      and approved_by is not null
      and approved_at is not null
    )),
  constraint source_rights_grants_expiry_chk
    check (expires_at is null or approved_at is null or expires_at > approved_at)
);

create index if not exists source_rights_grants_catalog_idx
  on public.source_rights_grants (catalog_id, status, expires_at desc);

-- These are server-managed authorization records. End users must not write them.
alter table public.viewer_age_assurance enable row level security;
alter table public.viewer_entitlements enable row level security;
alter table public.source_rights_grants enable row level security;

revoke all on table public.viewer_age_assurance from public, anon, authenticated;
revoke all on table public.viewer_entitlements from public, anon, authenticated;
revoke all on table public.source_rights_grants from public, anon, authenticated;

grant select, insert, update, delete on table public.viewer_age_assurance to service_role;
grant select, insert, update, delete on table public.viewer_entitlements to service_role;
grant select, insert, update, delete on table public.source_rights_grants to service_role;

commit;

      and verified_at is not null
      and expires_at is not null
      and expires_at > verified_at
      and country_code is not null
    ))
);

create index if not exists viewer_age_assurance_lookup_idx
  on public.viewer_age_assurance (viewer_id, status, expires_at desc);

create table if not exists public.viewer_entitlements (
  id uuid primary key default gen_random_uuid(),
  viewer_id uuid not null references auth.users(id) on delete cascade,
  content_id text not null,
  entitlement_code text not null,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'expired', 'revoked')),
  issuer text not null,
  external_reference_hash text,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint viewer_entitlements_window_chk
    check (ends_at is null or ends_at > starts_at)
);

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
  approved_by uuid references auth.users(id) on delete set null,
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
      and rights_holder is not null
      and license_reference is not null
      and evidence_uri is not null
      and approved_by is not null
      and approved_at is not null
    )),
  constraint source_rights_grants_expiry_chk
    check (expires_at is null or approved_at is null or expires_at > approved_at)
);

create index if not exists source_rights_grants_catalog_idx
  on public.source_rights_grants (catalog_id, status, expires_at desc);

-- These are server-managed authorization records. End users must not write them.
alter table public.viewer_age_assurance enable row level security;
alter table public.viewer_entitlements enable row level security;
alter table public.source_rights_grants enable row level security;

revoke all on table public.viewer_age_assurance from public, anon, authenticated;
revoke all on table public.viewer_entitlements from public, anon, authenticated;
revoke all on table public.source_rights_grants from public, anon, authenticated;

grant select, insert, update, delete on table public.viewer_age_assurance to service_role;
grant select, insert, update, delete on table public.viewer_entitlements to service_role;
grant select, insert, update, delete on table public.source_rights_grants to service_role;

commit;

      and verified_at is not null
      and expires_at is not null
      and expires_at > verified_at
      and country_code is not null
    ))
);

create index if not exists viewer_age_assurance_lookup_idx
  on public.viewer_age_assurance (viewer_id, status, expires_at desc);

create table if not exists public.viewer_entitlements (
  id uuid primary key default gen_random_uuid(),
  viewer_id uuid not null references auth.users(id) on delete cascade,
  content_id text not null,
  entitlement_code text not null,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'expired', 'revoked')),
  issuer text not null,
  external_reference_hash text,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint viewer_entitlements_window_chk
    check (ends_at is null or ends_at > starts_at)
);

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
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint source_rights_grants_territories_chk
    check (array_position(territory_allowlist, null) is null),
  constraint source_rights_grants_approval_evidence_chk
    check (status <> 'approved' or (
      rights_holder is not null
      and license_reference is not null
      and evidence_uri is not null
      and approved_by is not null
      and approved_at is not null
    )),
  constraint source_rights_grants_expiry_chk
    check (expires_at is null or approved_at is null or expires_at > approved_at)
);

create index if not exists source_rights_grants_catalog_idx
  on public.source_rights_grants (catalog_id, status, expires_at desc);

-- These are server-managed authorization records. End users must not write them.
alter table public.viewer_age_assurance enable row level security;
alter table public.viewer_entitlements enable row level security;
alter table public.source_rights_grants enable row level security;

revoke all on table public.viewer_age_assurance from public, anon, authenticated;
revoke all on table public.viewer_entitlements from public, anon, authenticated;
revoke all on table public.source_rights_grants from public, anon, authenticated;

grant select, insert, update, delete on table public.viewer_age_assurance to service_role;
grant select, insert, update, delete on table public.viewer_entitlements to service_role;
grant select, insert, update, delete on table public.source_rights_grants to service_role;

commit;
