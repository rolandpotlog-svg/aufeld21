import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type { SupabaseClient } from '@supabase/supabase-js';
import { acknowledgeInvitation, christmasInvitation, invitationIsActive, readInvitationReceipt, shouldOpenInvitation } from './announcements.ts';

test('Christmas invitation uses the approved Vienna event and expires after its calendar day', () => {
  assert.equal(christmasInvitation.startsAt, '2027-01-08T15:30:00+01:00');
  assert.equal(invitationIsActive(Date.parse('2026-12-03T22:59:59Z')), false);
  assert.equal(invitationIsActive(Date.parse('2026-12-03T23:00:00Z')), true);
  assert.equal(invitationIsActive(Date.parse('2027-01-08T22:59:59Z')), true);
  assert.equal(invitationIsActive(Date.parse('2027-01-08T23:00:00Z')), false);
  assert.equal(invitationIsActive(NaN), false);
});

test('invitation waits for loading and existing dialogs; reading suppresses auto-open but allows reopening', () => {
  const state = { active: true, blocked: false, status: 'unread' as const, dismissed: false, manual: false };
  assert.equal(shouldOpenInvitation(state), true);
  for (const change of [{ active: false }, { blocked: true }, { status: 'loading' as const }, { status: 'read' as const }, { dismissed: true }]) {
    assert.equal(shouldOpenInvitation({ ...state, ...change }), false);
  }
  assert.equal(shouldOpenInvitation({ ...state, status: 'read', dismissed: true, manual: true }), true);
  assert.equal(shouldOpenInvitation({ ...state, active: false, manual: true }), false);
  assert.equal(shouldOpenInvitation({ ...state, blocked: true, manual: true }), false);
});

test('receipt queries are member-scoped, idempotent and verify the persisted acknowledgement', async () => {
  const calls: unknown[] = [];
  let receipt: unknown = null;
  let failure: unknown = null;
  const signal = new AbortController().signal;
  const db = { from(table: string) {
    calls.push(table);
    const query = {
      select(columns: string) { calls.push(['select', columns]); return query; },
      eq(column: string, value: string) { calls.push(['eq', column, value]); return query; },
      maybeSingle() { return query; },
      upsert(row: unknown, options: unknown) { calls.push(['upsert', row, options]); return query; },
      abortSignal(actual: AbortSignal) { assert.equal(actual, signal); return query; },
      then(resolve: (value: { data: unknown; error: unknown }) => unknown) { return Promise.resolve({ data: receipt, error: failure }).then(resolve); },
    };
    return query;
  } } as unknown as SupabaseClient;
  assert.equal(await readInvitationReceipt(db, 'member-a', signal), false);
  await assert.rejects(() => acknowledgeInvitation(db, 'member-a', signal), /Noch nicht gespeichert/);
  receipt = { announcement_id: christmasInvitation.id };
  await acknowledgeInvitation(db, 'member-a', signal);
  assert.ok(calls.some(call => JSON.stringify(call) === JSON.stringify(['eq', 'member_id', 'member-a'])));
  assert.ok(calls.some(call => JSON.stringify(call) === JSON.stringify(['eq', 'announcement_id', christmasInvitation.id])));
  assert.ok(calls.some(call => JSON.stringify(call) === JSON.stringify(['upsert', { member_id: 'member-a', announcement_id: christmasInvitation.id }, { onConflict: 'member_id,announcement_id', ignoreDuplicates: true }])));
  failure = { message: 'Sensitive database internals' };
  await assert.rejects(() => acknowledgeInvitation(db, 'member-a', signal), /Noch nicht gespeichert/);
  await assert.rejects(() => readInvitationReceipt(db, 'member-a', signal), /Lesebestätigung/);
});

test('portal mounts invitation only after auth/setup gates and does not limit it to tenant/admin roles', async () => {
  const source = await readFile(new URL('../../app/portal/page.tsx', import.meta.url), 'utf8');
  const mount = source.indexOf('<ChristmasAnnouncement');
  assert.ok(mount > source.indexOf('if (!authReady || !sessionReady)'));
  assert.ok(mount > source.indexOf('if (passwordSetup && session)'));
  assert.ok(mount > source.indexOf('if (!member)'));
  assert.match(source.slice(mount - 85, mount), /member\.active && \(demo \|\| session\?\.user\.id === member\.id\)/);
  assert.match(source.slice(mount, mount + 220), /key=\{member.id\}/);
  assert.match(source.slice(mount, mount + 220), /blocked=\{portalDialogOpen\}/);
  const design = await readFile(new URL('../../app/portal/christmas-invitation.tsx', import.meta.url), 'utf8');
  for (const text of ['08.01.2027', '15:30 Uhr', 'Aufeldstraße 21, 4050 Traun', 'Einladung gelesen']) assert.ok(design.includes(text));
  const css = await readFile(new URL('../../app/portal/christmas-invitation.module.css', import.meta.url), 'utf8');
  for (const text of ['100dvh', 'safe-area-inset-bottom', 'overflow: auto', 'overscroll-behavior: contain', 'prefers-reduced-motion', 'minmax(0, 1fr)']) assert.ok(css.includes(text));
});
