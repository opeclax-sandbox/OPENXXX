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

    `);
    for (const name of [
      "20261215000000_hxx_source_catalog_baseline.sql",
      "20261216000100_add_rights_age_entitlement_and_provider_events.sql",
      "20261216000200_save_provider_webhook_event.sql"
    ]) {
      await db.exec(await readFile(new URL(`../../../supabase/migrations/${name}`, import.meta.url), "utf8"));
    }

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

    const catalogInsert = `
      insert into public.hxx_source_catalog (
        source_id, external_id, title, rights_status, rights_holder, license_reference,
        rights_evidence_url, performer_age_verified, performer_consent_verified, playback_url
      ) values ('source', $1, 'Title', $2, 'Holder', 'License', $3, true, true, 'https://media.example/stream')
    `;
    await db.query(catalogInsert, ["pending", "pending_review", null]);
    for (const status of ["approved_metadata", "approved_stream"]) {
      await assert.rejects(db.query(catalogInsert, [status, status, null]), /hxx_source_catalog_approved_evidence_chk/);
      await assert.rejects(db.query(catalogInsert, [status, status, "http://evidence.example"]), /hxx_source_catalog_approved_evidence_chk/);
      await db.query(catalogInsert, [status, status, "https://evidence.example"]);
    }

    const save = async (type: string, id: string, time: string, state: object, hash = "a".repeat(64)) => {
      const result = await db.query<{ result: string }>(
        "select public.save_provider_webhook_event($1, $2, $3, $4, $5, $6::jsonb) as result",
        [type + "-provider", id, type, hash, time, JSON.stringify(state)]
      );
      return result.rows[0]?.result;
    };
    await db.exec("set role authenticated");
    await assert.rejects(save("age_assurance", "denied", "2026-12-20", {}), /permission denied/);
    await db.exec("reset role; alter role service_role bypassrls; set role service_role;");

    for (const [type, table, firstStatus, fields] of [
      ["age_assurance", "viewer_age_assurance", "rejected", {}],
      ["entitlement", "viewer_entitlements", "active", {
        content_id: "vod", entitlement_code: "watch", starts_at: "2026-12-01"
      }]
    ] as const) {
      const state = { viewer_id: viewer, ...fields, status: firstStatus };
      assert.equal(await save(type, "new", "2026-12-20", state), "saved");
      assert.equal(await save(type, "new", "2026-12-20", state), "duplicate");
      assert.equal(await save(type, "new", "2026-12-21", { ...state, status: "revoked" }, "b".repeat(64)), "reused");
      assert.equal(await save(type, "old", "2026-12-19", { ...state, status: "revoked" }), "stale");
      await assert.rejects(save(type, "failed", "2026-12-21", { ...state, status: "invalid" }), /check constraint/);
      assert.deepEqual((await db.query(`select status from public.${table} where ${type === "entitlement" ? "issuer" : "provider"} = $1`, [type + "-provider"])).rows, [{ status: firstStatus }]);
      assert.deepEqual((await db.query("select event_id from public.provider_webhook_events where event_type = $1", [type])).rows, [{ event_id: "new" }]);
      assert.equal(await save(type, "next", "2026-12-21", { ...state, status: "revoked" }), "saved");
      assert.deepEqual((await db.query(`select status from public.${table} where ${type === "entitlement" ? "issuer" : "provider"} = $1`, [type + "-provider"])).rows, [{ status: "revoked" }]);
    }
  } finally {
    await db.close();
  }
});
