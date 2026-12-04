-- Shared tenant credentials: encrypted by Vault, never seeded in source.
-- Public RPCs are invokers; privileged implementation stays outside the Data API.
create schema if not exists portal_private;
revoke all on schema portal_private from public, anon;
grant usage on schema portal_private to authenticated;

create function portal_private.get_space_printer() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'Active membership required' using errcode = '42501';
  end if;
  select decrypted_secret::jsonb into result from vault.decrypted_secrets
    where name = 'aufeld21_member_printer';
  return result;
end;
$$;

create function portal_private.set_space_printer(candidate_username text, candidate_password text, expected_version uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare secret_id uuid; previous jsonb; next_version uuid := gen_random_uuid();
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Active administrator required' using errcode = '42501';
  end if;
  if candidate_username is null or length(btrim(candidate_username)) not between 1 and 200
    or candidate_password is null or length(candidate_password) not between 1 and 512
    or length(btrim(candidate_password)) = 0
    or candidate_username ~ '[[:cntrl:]]' or candidate_password ~ '[[:cntrl:]]' then
    raise exception 'Invalid printer credentials' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('aufeld21_member_printer', 0));
  select id, decrypted_secret::jsonb into secret_id, previous
    from vault.decrypted_secrets where name = 'aufeld21_member_printer';
  if (previous->>'version')::uuid is distinct from expected_version then
    raise exception 'Printer credentials changed; reload first' using errcode = '40001';
  end if;
  if secret_id is null then
    perform vault.create_secret(
      jsonb_build_object('username', btrim(candidate_username), 'password', candidate_password, 'version', next_version)::text,
      'aufeld21_member_printer', 'Shared printer/scanner access for active AUFELD21 members');
  else
    perform vault.update_secret(secret_id,
      jsonb_build_object('username', btrim(candidate_username), 'password', candidate_password, 'version', next_version)::text);
  end if;
  return next_version;
end;
$$;

create function public.get_space_printer() returns jsonb
language sql security invoker set search_path = '' as $$ select portal_private.get_space_printer(); $$;
create function public.set_space_printer(candidate_username text, candidate_password text, expected_version uuid)
returns uuid language sql security invoker set search_path = '' as $$
  select portal_private.set_space_printer(candidate_username, candidate_password, expected_version);
$$;

revoke all on function portal_private.get_space_printer() from public, anon, authenticated, service_role;
revoke all on function portal_private.set_space_printer(text,text,uuid) from public, anon, authenticated, service_role;
revoke all on function public.get_space_printer() from public, anon, authenticated, service_role;
revoke all on function public.set_space_printer(text,text,uuid) from public, anon, authenticated, service_role;
grant execute on function portal_private.get_space_printer(), portal_private.set_space_printer(text,text,uuid),
  public.get_space_printer(), public.set_space_printer(text,text,uuid) to authenticated;
