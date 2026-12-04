import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('announcement RLS: all active roles acknowledge only themselves; anonymous, inactive and cross-account writes fail', async () => {
  const db = new PGlite();
  const ids = Array.from({ length: 6 }, (_, index) => `00000000-0000-4000-8000-00000000000${index + 1}`);
  const invitation = 'christmas-2027-01-08-v1';
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid; $$;
      create table public.members(id uuid primary key, role text, active boolean);
      create function public.is_member() returns boolean language sql stable security definer set search_path='' as $$
        select exists(select 1 from public.members where id=auth.uid() and active); $$;
    `);
    for (const [index, role] of ['admin', 'member', 'employee', 'partner', 'member'].entries()) {
      await db.query('insert into public.members values ($1,$2,$3)', [ids[index], role, index !== 4]);
    }
    const directory = new URL('../../supabase/migrations/', import.meta.url);
    const file = (await readdir(directory)).find(name => name.endsWith('_member_announcement_receipts.sql'));
    assert.ok(file);
    await db.exec(await readFile(new URL(file, directory), 'utf8'));
    const login = async (id: string, role = 'authenticated') => {
      await db.exec(`reset role; set role ${role}`);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    };
    const read = () => db.query<{ member_id: string; read_at: string }>('select * from public.member_announcement_receipts');
    const acknowledge = (id: string, key = invitation) => db.query('insert into public.member_announcement_receipts(member_id,announcement_id) values ($1,$2) on conflict (member_id,announcement_id) do nothing', [id, key]);
    await login('', 'anon');
    await assert.rejects(read, /permission denied/);
    await assert.rejects(() => acknowledge(ids[0]), /permission denied/);
    for (const id of ids.slice(0, 4)) {
      await login(id);
      assert.equal((await read()).rows.length, 0);
      await acknowledge(id);
      const first = (await read()).rows;
      assert.equal(first.length, 1);
      assert.equal(first[0].member_id, id);
      await acknowledge(id);
      assert.deepEqual((await read()).rows, first, 'retry leaves original server timestamp intact');
      await assert.rejects(() => acknowledge(ids[4]), /row-level security/);
      await assert.rejects(() => acknowledge(id, 'invented-announcement'), /check constraint/);
      await assert.rejects(() => db.query('update public.member_announcement_receipts set member_id=$1', [ids[4]]), /permission denied/);
      await assert.rejects(() => db.query('delete from public.member_announcement_receipts'), /permission denied/);
      await assert.rejects(() => db.query('insert into public.member_announcement_receipts(member_id,announcement_id,read_at) values ($1,$2,now())', [id, invitation]), /permission denied/);
    }
    for (const id of ['', ids[4], ids[5]]) {
      await login(id);
      assert.equal((await read()).rows.length, 0);
      await assert.rejects(() => acknowledge(ids[4]), /row-level security/);
    }
    await db.exec('reset role');
    await db.query('update public.members set active=false where id=$1', [ids[0]]);
    await login(ids[0]);
    assert.equal((await read()).rows.length, 0, 'deactivation applies to existing sessions');
    await assert.rejects(() => acknowledge(ids[0]), /row-level security/);
  } finally { await db.close(); }
});
