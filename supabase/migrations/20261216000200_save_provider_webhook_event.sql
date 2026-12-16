begin;

create function public.save_provider_webhook_event(
  p_provider text,
  p_event_id text,
  p_event_type text,
  p_payload_hash text,
  p_occurred_at timestamptz,
  p_state jsonb
) returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  existing_hash text;
  age_state public.viewer_age_assurance;
  entitlement_state public.viewer_entitlements;
begin
  -- Claim the event ID before touching state, serializing concurrent deliveries of that ID.
  insert into public.provider_webhook_events (provider, event_id, event_type, payload_hash, occurred_at)
  values (p_provider, p_event_id, p_event_type, p_payload_hash, p_occurred_at)
  on conflict (provider, event_id) do nothing;

  if not found then
    select e.payload_hash into existing_hash
      from public.provider_webhook_events e
      where e.provider = p_provider and e.event_id = p_event_id;
    if existing_hash = p_payload_hash then
      return 'duplicate';
    end if;
    return 'reused';
  end if;

  if p_event_type = 'age_assurance' then
    age_state := jsonb_populate_record(null::public.viewer_age_assurance, p_state);
    insert into public.viewer_age_assurance as current_state (
      viewer_id, provider, status, proof_reference_hash, country_code,
      verified_at, expires_at, revoked_at, updated_at
    ) values (
      age_state.viewer_id, p_provider, age_state.status, age_state.proof_reference_hash, age_state.country_code,
      age_state.verified_at, age_state.expires_at, age_state.revoked_at, p_occurred_at
    )
    on conflict (viewer_id, provider) do update set
      status = excluded.status,
      proof_reference_hash = excluded.proof_reference_hash,
      country_code = excluded.country_code,
      verified_at = excluded.verified_at,
      expires_at = excluded.expires_at,
      revoked_at = excluded.revoked_at,
      updated_at = excluded.updated_at
    where current_state.updated_at <= excluded.updated_at;
  else
    entitlement_state := jsonb_populate_record(null::public.viewer_entitlements, p_state);
    insert into public.viewer_entitlements as current_state (
      viewer_id, content_id, entitlement_code, status, issuer, external_reference_hash,
      starts_at, ends_at, updated_at
    ) values (
      entitlement_state.viewer_id, entitlement_state.content_id, entitlement_state.entitlement_code,
      entitlement_state.status, p_provider, entitlement_state.external_reference_hash,
      entitlement_state.starts_at, entitlement_state.ends_at, p_occurred_at
    )
    on conflict (viewer_id, content_id, entitlement_code, issuer) do update set
      status = excluded.status,
      external_reference_hash = excluded.external_reference_hash,
      starts_at = excluded.starts_at,
      ends_at = excluded.ends_at,
      updated_at = excluded.updated_at
    where current_state.updated_at <= excluded.updated_at;
  end if;

  if found then
    return 'saved';
  end if;

  -- Preserve the existing contract: only events that applied a state change are recorded.
  delete from public.provider_webhook_events
    where provider = p_provider and event_id = p_event_id;
  return 'stale';
end;
$$;

revoke all on function public.save_provider_webhook_event(text, text, text, text, timestamptz, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_provider_webhook_event(text, text, text, text, timestamptz, jsonb)
  to service_role;

commit;
