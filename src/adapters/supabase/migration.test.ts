import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("timestamped migration applies on an ephemeral PostgreSQL engine and enforces grants", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin;
      create schema auth;
      create table auth.users (id uuid primary key);
      create table public.hxx_source_catalog (id uuid primary key);
    `);
    const migration = await readFile(
      new URL("../../../supabase/migrations/20261216000100_add_rights_age_entitlement_and_provider_events.sql", import.meta.url),
      "utf8"
    );
    await db.exec(migration);

    const checks = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('viewer_age_assurance','viewer_entitlements','source_rights_grants','age_assurance_sessions','provider_webhook_events','managed_media_objects') order by c.relname"
    );
    assert.equal(checks.rows.length, 6);
    assert.equal(checks.rows.every((row) => row.relrowsecurity), true);

    const grants = await db.query<{ anon_select: boolean; service_select: boolean }>(`
      select
        has_table_privilege('anon', 'public.viewer_age_assurance', 'select') as anon_select,
        has_table_privilege('service_role', 'public.viewer_age_assurance', 'select') as service_select
    `);
    assert.equal(grants.rows[0]?.anon_select, false);
    assert.equal(grants.rows[0]?.service_select, true);

    const viewer = "00000000-0000-4000-8000-000000000001";
    await db.query("insert into auth.users(id) values ($1)", [viewer]);
    await assert.rejects(() => db.query(`
      insert into public.viewer_age_assurance
        (viewer_id, provider, status, proof_reference_hash, country_code, verified_at, expires_at)
      values ($1, 'yoti', 'verified', null, 'VN', now(), now() + interval '1 day')
    `, [viewer]));

    await db.query(`
      insert into public.viewer_age_assurance
        (viewer_id, provider, status, proof_reference_hash, country_code, verified_at, expires_at)
      values ($1, 'yoti', 'verified', repeat('a', 64), 'VN', now(), now() + interval '1 day')
    `, [viewer]);
  } finally {
    await db.close();
  }
});
