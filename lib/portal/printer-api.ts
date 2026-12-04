import type { SupabaseClient } from '@supabase/supabase-js';
import { smallJson } from '../contacts/input.ts';
import { printerAccess, printerInput } from './printer.ts';

type PrinterClient = Pick<SupabaseClient, 'rpc'>;
type Authorize = (request: Request) => Promise<PrinterClient | null>;
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: {
  'Cache-Control': 'private, no-store', 'Vary': 'Authorization', 'X-Content-Type-Options': 'nosniff',
} });
const unavailable = () => json({ error: 'Der Drucker-Zugang ist gerade nicht erreichbar. Bitte erneut versuchen.' }, 503);

export function printerHandlers(authorize: Authorize) {
  return {
    async GET(request: Request) {
      try {
        const db = await authorize(request);
        if (!db) return json({ error: 'Bitte melde dich erneut an.' }, 401);
        const { data, error } = await db.rpc('get_space_printer');
        if (error?.code === '42501') return json({ error: 'Nur freigeschaltete Mitglieder haben Zugriff.' }, 403);
        if (error || (data !== null && !printerAccess(data))) return unavailable();
        return json({ credentials: data === null ? null : printerAccess(data) });
      } catch { return unavailable(); }
    },
    async PUT(request: Request) {
      try {
        const db = await authorize(request);
        if (!db) return json({ error: 'Bitte melde dich erneut an.' }, 401);
        let body: unknown;
        try { body = await smallJson(request, 8192); }
        catch { return json({ error: 'Ungültige Eingabe oder Anfrage zu groß.' }, 400); }
        const input = printerInput(body);
        if (!input) return json({ error: 'Bitte Benutzername und Passwort vollständig und ohne Zeilenumbrüche eingeben.' }, 400);
        const { data, error } = await db.rpc('set_space_printer', {
          candidate_username: input.username, candidate_password: input.password, expected_version: input.version,
        });
        if (error?.code === '42501') return json({ error: 'Nur aktive Admins dürfen den Zugang ändern.' }, 403);
        if (error?.code === '40001') return json({ error: 'Die Zugangsdaten wurden inzwischen geändert. Bitte neu laden und erneut prüfen.' }, 409);
        if (error || typeof data !== 'string') return unavailable();
        // Never echo credentials from a write or include database errors in responses/logs.
        return json({ ok: true, version: data });
      } catch { return unavailable(); }
    },
  };
}
