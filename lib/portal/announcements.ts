import type { SupabaseClient } from '@supabase/supabase-js';

export const christmasInvitation = {
  id: 'christmas-2027-01-08-v1',
  visibleFrom: '2026-12-04T00:00:00+01:00',
  startsAt: '2027-01-08T15:30:00+01:00',
  // Hide after the event's calendar day in Vienna, without inventing an end time.
  visibleUntil: '2027-01-09T00:00:00+01:00',
} as const;

export function invitationIsActive(now = Date.now()) {
  return now >= Date.parse(christmasInvitation.visibleFrom) && now < Date.parse(christmasInvitation.visibleUntil);
}

export function shouldOpenInvitation({ active, blocked, status, dismissed, manual }: {
  active: boolean; blocked: boolean; status: 'loading' | 'read' | 'unread'; dismissed: boolean; manual: boolean;
}) {
  return active && !blocked && (manual || (status === 'unread' && !dismissed));
}

export async function readInvitationReceipt(db: SupabaseClient, memberId: string, signal: AbortSignal) {
  const { data, error } = await db.from('member_announcement_receipts')
    .select('announcement_id').eq('member_id', memberId).eq('announcement_id', christmasInvitation.id)
    .abortSignal(signal).maybeSingle();
  if (error) throw new Error('Die Lesebestätigung konnte nicht geladen werden.');
  return data?.announcement_id === christmasInvitation.id;
}

export async function acknowledgeInvitation(db: SupabaseClient, memberId: string, signal: AbortSignal) {
  const { error } = await db.from('member_announcement_receipts')
    .upsert({ member_id: memberId, announcement_id: christmasInvitation.id }, {
      onConflict: 'member_id,announcement_id', ignoreDuplicates: true,
    }).abortSignal(signal);
  // A retry/second device must not overwrite the original server timestamp.
  if (error || !await readInvitationReceipt(db, memberId, signal)) {
    throw new Error('Noch nicht gespeichert. Bitte versuche es erneut oder schließe die Einladung über das Kreuz.');
  }
}
