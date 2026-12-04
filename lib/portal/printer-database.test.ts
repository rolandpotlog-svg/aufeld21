import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('printer Vault access: active members read, only active admins write, no anonymous/direct vault access or stale overwrite', async () => {
  const db = new PGlite();
  const admin = '00000000-0000-4000-8000-000000000001';
  const member = '00000000-0000-4000-8000-000000000002';
  const inactive = '00000000-0000-4000-8000-000000000003';
  const unknown = '00000000-0000-4000-8000-000000000004';
  try {
    // Vault API test double only: PGlite does not contain Supabase's encryption extension.
    // All values below are fictional; production uses the existing real Vault extension.
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid; $$;
      create table public.members(id uuid primary key, role text, active boolean);
      create function public.is_member() returns boolean language sql stable security definer set search_path='' as $$
        select exists(select 1 from public.members where id=auth.uid() and active); $$;
      create function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$
        select exists(select 1 from public.members where id=auth.uid() and active and role='admin'); $$;
      create schema vault;
      create table vault.secrets(id uuid primary key default gen_random_uuid(), name text unique, secret text);
      create view vault.decrypted_secrets as select id,name,secret as decrypted_secret from vault.secrets;
      create function vault.create_secret(new_secret text, new_name text default null, new_description text default '') returns uuid language sql as $$
        insert into vault.secrets(name,secret) values(new_name,new_secret) returning id; $$;
      create function vault.update_secret(secret_id uuid, new_secret text default null, new_name text default null, new_description text default null) returns void language sql as $$
        update vault.secrets set secret=coalesce(new_secret,secret), name=coalesce(new_name,name) where id=secret_id; $$;
    `);
    await db.query('insert into public.members values ($1,$2,true),($3,$4,true),($5,$2,false)', [admin,'admin',member,'employee',inactive]);
    const directory = new URL('../../supabase/migrations/', import.meta.url);
    const file = (await readdir(directory)).find(name => name.endsWith('_member_printer_access.sql'));
    assert.ok(file);
    await db.exec(await readFile(new URL(file, directory), 'utf8'));
    const login = async (id: string, role = 'authenticated') => {
      await db.exec(`reset role; set role ${role}`);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    };
    const read = () => db.query<{ value: { username: string; password: string; version: string } | null }>('select public.get_space_printer() as value');
    const write = (version: string | null, password = 'Test-Only-Not-Real') => db.query<{ version: string }>('select public.set_space_printer($1,$2,$3) as version', ['Shared-test-printer',password,version]);
    await login('', 'anon');
    await assert.rejects(read, /permission denied/);
    await assert.rejects(() => write(null), /permission denied/);
    for (const id of ['', inactive, unknown]) {
      await login(id);
      await assert.rejects(read, /Active membership/);
      await assert.rejects(() => write(null), /Active administrator/);
    }
    await login(member);
    assert.equal((await read()).rows[0].value, null);
    await assert.rejects(() => write(null), /Active administrator/);
    await assert.rejects(() => db.query('select * from vault.decrypted_secrets'), /permission denied/);
    await login(admin);
    await assert.rejects(() => db.query('select * from vault.decrypted_secrets'), /permission denied/);
    for (const password of ['', ' ', 'bad\npassword', 'x'.repeat(513)]) await assert.rejects(() => write(null, password), /Invalid printer/);
    const first = (await write(null)).rows[0].version;
    assert.ok(first);
    await login(member);
    assert.deepEqual((await read()).rows[0].value, { username: 'Shared-test-printer', password: 'Test-Only-Not-Real', version: first });
    await assert.rejects(() => write(first), /Active administrator/);
    await login(admin);
    await assert.rejects(() => write(null), /changed; reload/);
    const second = (await write(first, ' Second-Test-Only ')).rows[0].version;
    assert.notEqual(first, second);
    await assert.rejects(() => write(first), /changed; reload/);
    assert.equal((await read()).rows[0].value?.password, ' Second-Test-Only ');
    await db.exec('reset role');
    assert.equal((await db.query('select * from vault.secrets')).rows.length, 1, 'updates reuse the same secret');
    await db.query('update public.members set active=false where id=$1', [member]);
    await login(member);
    await assert.rejects(read, /Active membership/, 'deactivation is checked on every read');
    await db.exec('reset role');
    await db.query("update public.members set role='member' where id=$1", [admin]);
    await login(admin);
    await assert.rejects(() => write(second), /Active administrator/, 'role changes apply without a new token');
    await login('', 'service_role');
    await assert.rejects(read, /permission denied/);
  } finally { await db.close(); }
});
