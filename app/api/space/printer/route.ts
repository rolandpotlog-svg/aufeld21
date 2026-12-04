import { createClient } from '@supabase/supabase-js';
import { printerHandlers } from '@/lib/portal/printer-api';

export const dynamic = 'force-dynamic';

const handlers = printerHandlers(async request => {
  const token = request.headers.get('authorization');
  if (!token?.startsWith('Bearer ') || !token.slice(7).trim()) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('Printer server configuration missing');
  // Keep the caller's identity all the way to Postgres. Never use a service key here.
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: token }, fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
  });
  const { data: { user }, error } = await db.auth.getUser(token.slice(7));
  return error || !user ? null : db;
});

export const GET = handlers.GET;
export const PUT = handlers.PUT;
