"use client";

import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { TreePine } from "lucide-react";
import { acknowledgeInvitation, christmasInvitation, invitationIsActive, readInvitationReceipt, shouldOpenInvitation } from "@/lib/portal/announcements";
import { ChristmasInvitation } from "./christmas-invitation";

export function ChristmasAnnouncement({ memberId, supabase, blocked, showCard }: {
  memberId: string; supabase: SupabaseClient | null; blocked: boolean; showCard: boolean;
}) {
  const demoKey = `aufeld21:demo-announcement:${memberId}:${christmasInvitation.id}`;
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState<'loading' | 'read' | 'unread'>(() => {
    // The local demo has no account store. Production always loads its receipt from Supabase.
    if (supabase || typeof window === 'undefined') return 'loading';
    try { return window.localStorage.getItem(demoKey) === 'read' ? 'read' : 'unread'; }
    catch { return 'unread'; }
  });
  const [dismissed, setDismissed] = useState(false);
  const [manual, setManual] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    const update = () => setActive(invitationIsActive());
    update();
    const timer = window.setInterval(update, 60_000);
    window.addEventListener('focus', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); };
  }, []);

  useEffect(() => {
    if (!invitationIsActive() || !supabase) return;
    let mounted = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12_000);
    readInvitationReceipt(supabase, memberId, controller.signal)
      .then(read => { if (mounted) setStatus(read ? 'read' : 'unread'); })
      // An unavailable acknowledgement store must not hide the invitation from members.
      .catch(() => { if (mounted) setStatus('unread'); })
      .finally(() => window.clearTimeout(timer));
    return () => { mounted = false; controller.abort(); window.clearTimeout(timer); };
  }, [memberId, supabase]);

  useEffect(() => () => { request.current?.abort(); }, []);

  function close() { setManual(false); setDismissed(true); setError(''); }

  async function confirm() {
    if (request.current) return;
    if (status === 'read') { close(); return; }
    const controller = new AbortController();
    request.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 12_000);
    setSaving(true); setError('');
    try {
      if (supabase) await acknowledgeInvitation(supabase, memberId, controller.signal);
      else { try { window.localStorage.setItem(demoKey, 'read'); } catch { /* Demo works even with storage disabled. */ } }
      if (controller.signal.aborted) throw new Error('Request aborted');
      setStatus('read'); close();
    } catch {
      setError('Noch nicht gespeichert. Bitte versuche es erneut oder schließe die Einladung über das Kreuz.');
    } finally {
      window.clearTimeout(timer);
      request.current = null;
      setSaving(false);
    }
  }

  if (!active) return null;
  const open = shouldOpenInvitation({ active, blocked, status, dismissed, manual });
  return (
    <>
      {showCard && <div className="mx-auto max-w-[1500px] px-4 pt-6 sm:px-6 sm:pt-8">
        <button type="button" onClick={() => { setError(''); setManual(true); }}
          className="flex min-h-20 w-full items-center gap-3 rounded-2xl border border-emerald-800/15 bg-[#173c2e] p-4 text-left text-white shadow-sm sm:gap-4 sm:px-6"
          aria-label="Einladung zur Weihnachtsfeier öffnen">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/10 text-[#f9d783]"><TreePine size={25} aria-hidden="true" /></span>
          <span className="min-w-0 flex-1"><span className="block text-base font-semibold">Unsere Weihnachtsfeier</span><span className="mt-1 block text-sm leading-6 text-emerald-50">08.01.2027 · 15:30 Uhr · AUFELD21</span><span className="mt-1 block text-sm font-semibold text-[#f9d783] sm:hidden">Einladung ansehen</span></span>
          <span className="hidden rounded-xl bg-white/10 px-4 py-3 text-sm font-semibold sm:block">Einladung ansehen</span>
        </button>
      </div>}
      <ChristmasInvitation open={open} onClose={close} onConfirm={confirm} saving={saving} error={error} />
    </>
  );
}
