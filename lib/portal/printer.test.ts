import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type { SupabaseClient } from '@supabase/supabase-js';
import { printerInput } from './printer.ts';
import { printerHandlers } from './printer-api.ts';

const version = '00000000-0000-4000-8000-000000000001';
const credentials = { username: 'test-print-only', password: ' Fake-Only ', version };
const request = (body: unknown) => new Request('https://example.test/api/space/printer', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
function client(response: { data: unknown; error: { code: string; message?: string } | null }, calls: unknown[] = []) {
  return { rpc: async (...args: unknown[]) => { calls.push(args); return response; } } as unknown as Pick<SupabaseClient, 'rpc'>;
}

test('printer credentials validate size, version and control characters without trimming passwords', () => {
  assert.deepEqual(printerInput({ ...credentials, username: ' test-print-only ' }), credentials);
  assert.deepEqual(printerInput({ ...credentials, version: null }), { ...credentials, version: null });
  for (const invalid of [null, {}, { ...credentials, username: ' ' }, { ...credentials, password: '' },
    { ...credentials, username: 'x'.repeat(201) }, { ...credentials, password: 'x'.repeat(513) },
    { ...credentials, password: 'bad\nvalue' }, { ...credentials, username: 'bad\tvalue' },
    { ...credentials, version: undefined }, { ...credentials, version: 'not-a-uuid' }]) assert.equal(printerInput(invalid), null);
});

test('printer API denies missing login and always disables caching', async () => {
  const handlers = printerHandlers(async () => null);
  for (const response of [await handlers.GET(new Request('https://example.test')), await handlers.PUT(request(credentials))]) {
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('vary'), 'Authorization');
    assert.equal((await response.text()).includes(credentials.password), false);
  }
});

test('printer API reads only checked credentials and never exposes raw database errors', async () => {
  for (const [result, status] of [
    [{ data: null, error: null }, 200], [{ data: credentials, error: null }, 200],
    [{ data: { password: 'unexpected-secret' }, error: null }, 503],
    [{ data: null, error: { code: '42501', message: 'unexpected-secret' } }, 403],
    [{ data: null, error: { code: 'internal', message: 'unexpected-secret' } }, 503],
  ] as const) {
    const response = await printerHandlers(async () => client(result)).GET(new Request('https://example.test'));
    assert.equal(response.status, status);
    const text = await response.text();
    assert.equal(text.includes('unexpected-secret'), false);
    if (result.data === credentials) assert.deepEqual(JSON.parse(text), { credentials });
  }
});

test('printer API validates writes, forwards the expected version, and does not echo the password', async () => {
  const calls: unknown[] = [];
  const handlers = printerHandlers(async () => client({ data: version, error: null }, calls));
  assert.equal((await handlers.PUT(request({ ...credentials, password: '' }))).status, 400);
  assert.equal((await handlers.PUT(request({ ...credentials, password: 'a'.repeat(9000) }))).status, 400);
  assert.equal(calls.length, 0);
  const response = await handlers.PUT(request(credentials));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, version });
  assert.deepEqual(calls, [['set_space_printer', { candidate_username: credentials.username, candidate_password: credentials.password, expected_version: version }]]);
  for (const [code, status] of [['42501', 403], ['40001', 409], ['internal', 503]] as const) {
    const result = await printerHandlers(async () => client({ data: null, error: { code, message: 'unexpected-secret' } })).PUT(request(credentials));
    assert.equal(result.status, status);
    assert.equal((await result.text()).includes('unexpected-secret'), false);
  }
});

test('space status and printer UI retain privacy and mobile-safe controls', async () => {
  const portal = await readFile(new URL('../../app/portal/page.tsx', import.meta.url), 'utf8');
  const plan = await readFile(new URL('../../app/space-plan.tsx', import.meta.url), 'utf8');
  const card = await readFile(new URL('../../app/portal/printer-access.tsx', import.meta.url), 'utf8');
  const route = await readFile(new URL('../../app/api/space/printer/route.ts', import.meta.url), 'utf8');
  assert.match(portal, /Alles läuft\./);
  assert.match(portal, /Pissoir in Betrieb/);
  assert.doesNotMatch(portal + plan, /Pissoir[^\n]*außer Betrieb|Fast alles läuft/);
  assert.match(card, /min-w-0/); assert.match(card, /min-h-12/); assert.match(card, /text-base/);
  assert.match(card, /navigator\.clipboard\.writeText/);
  assert.doesNotMatch(card, /localStorage|sessionStorage|document\.cookie|console\./);
  assert.match(route, /auth\.getUser/);
  assert.doesNotMatch(route, /SUPABASE_SECRET_KEY|service_role/);
});
