"use client";

import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Check, Copy, Eye, EyeOff, Printer } from "lucide-react";
import { printerAccess, type PrinterAccess } from "@/lib/portal/printer";

const button = "min-h-12 rounded-xl border border-stone-200 px-4 text-sm font-semibold hover:bg-stone-50 disabled:opacity-50";
const input = "h-12 min-w-0 w-full rounded-xl border border-stone-200 bg-stone-50 px-3 text-base focus:outline-2 focus:outline-offset-2 focus:outline-emerald-700";

async function printerRequest(supabase: SupabaseClient, init: RequestInit = {}) {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session) throw new Error("Bitte melde dich erneut an.");
  const response = await fetch("/api/space/printer", {
    ...init, cache: "no-store", headers: {
      Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json",
    },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "Der Zugang konnte nicht geladen werden.");
  return body;
}

export function PrinterAccessCard({ supabase, manage = false }: { supabase: SupabaseClient | null; manage?: boolean }) {
  const [credentials, setCredentials] = useState<PrinterAccess | null>(null);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState<"username" | "password" | null>(null);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const busy = useRef(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    const controller = new AbortController();
    setLoading(true); setLoadError(""); setCredentials(null); setVisible(false);
    printerRequest(supabase, { signal: controller.signal }).then(body => {
      if (!active) return;
      const current = printerAccess(body.credentials);
      if (body.credentials !== null && !current) throw new Error("Der Zugang konnte nicht geladen werden.");
      setCredentials(current); setLoading(false);
    }).catch(error => {
      if (active) { setLoadError(error instanceof Error ? error.message : "Laden fehlgeschlagen."); setLoading(false); }
    });
    return () => { active = false; controller.abort(); };
  }, [supabase, attempt]);

  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);

  async function copy(field: "username" | "password") {
    if (!credentials) return;
    if (copyTimer.current) clearTimeout(copyTimer.current);
    try {
      await navigator.clipboard.writeText(credentials[field]);
      setCopied(field); setMessage(`${field === "username" ? "Benutzername" : "Passwort"} kopiert.`);
      copyTimer.current = setTimeout(() => { setCopied(null); setMessage(""); }, 3000);
    } catch {
      setCopied(null);
      setMessage("Kopieren ist hier nicht möglich. Blende das Passwort ein und markiere den Text zum manuellen Kopieren.");
    }
  }

  function reload() {
    setEditing(false); setPassword(""); setSaveError(""); setMessage(""); setAttempt(value => value + 1);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || busy.current) return;
    busy.current = true; setSaving(true); setSaveError(""); setMessage("");
    try {
      const result = await printerRequest(supabase, { method: "PUT", body: JSON.stringify({ username, password, version: credentials?.version ?? null }) });
      const next = printerAccess({ username, password, version: result.version });
      if (!result.ok || !next) throw new Error("Speichern konnte nicht bestätigt werden. Bitte neu laden und prüfen.");
      setCredentials(next); setPassword(""); setEditing(false); setVisible(false);
      setMessage("Gespeichert. Die gemeinsamen Zugangsdaten sind jetzt für alle freigeschalteten Mitglieder sichtbar.");
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Speichern konnte nicht bestätigt werden. Bitte neu laden und prüfen.");
    } finally { busy.current = false; setSaving(false); }
  }

  return <article className="mt-6 min-w-0 rounded-3xl border border-emerald-200 bg-white p-5 shadow-sm sm:p-6" aria-labelledby="printer-heading">
    <div className="flex items-center gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-800"><Printer size={22} aria-hidden="true" /></span>
      <h2 id="printer-heading" className="text-xl font-semibold tracking-tight">Drucker &amp; Scanner</h2>
    </div>
    <p className="mt-3 text-sm leading-6 text-stone-600">Gemeinsam im Space nutzen. Die Zugangsdaten sind nur nach dem Login für freigeschaltete Mitglieder sichtbar.</p>
    {loading ? <p className="mt-4 text-sm text-stone-600" role="status">Drucker-Zugang wird geladen …</p>
      : loadError ? <div className="mt-4 flex flex-wrap items-center gap-3"><p role="alert" className="text-sm text-red-800">{loadError}</p><button type="button" className={button} onClick={reload}>Erneut laden</button></div>
      : <>
        {credentials ? <div className="mt-4 grid min-w-0 gap-4 md:grid-cols-2">
          {(["username", "password"] as const).map(field => <div key={field} className="min-w-0">
            <label htmlFor={`printer-${field}`} className="mb-2 block text-sm font-medium text-stone-600">{field === "username" ? "Benutzername" : "Passwort"}</label>
            <div className="flex min-w-0 items-center gap-2">
              <input id={`printer-${field}`} type={field === "password" && !visible ? "password" : "text"} readOnly value={credentials[field]}
                autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} onFocus={event => event.currentTarget.select()}
                className={`${input} flex-1 font-mono`} />
              <button type="button" onClick={() => copy(field)} aria-label={`${field === "username" ? "Benutzername" : "Passwort"} kopieren`}
                className="flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-3 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
                {copied === field ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
                {copied === field ? "Kopiert" : "Kopieren"}
              </button>
            </div>
            {field === "password" && <button type="button" aria-pressed={visible} onClick={() => setVisible(value => !value)} className="mt-1 flex min-h-11 items-center gap-2 text-sm font-medium text-emerald-800">
              {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}{visible ? "Passwort ausblenden" : "Passwort anzeigen"}
            </button>}
          </div>)}
        </div> : <p className="mt-4 text-sm text-stone-600">{supabase ? "Die Zugangsdaten werden noch hinterlegt. Bei Fragen wende dich bitte an Julia oder Roland." : "In der lokalen Vorschau werden keine echten Zugangsdaten angezeigt."}</p>}
        {manage && !editing && <button type="button" disabled={!supabase} className={`${button} mt-4`} onClick={() => { setUsername(credentials?.username ?? ""); setPassword(""); setSaveError(""); setMessage(""); setEditing(true); }}>
          {credentials ? "Zugangsdaten ändern" : "Zugangsdaten hinterlegen"}
        </button>}
        {manage && editing && <form onSubmit={save} className="mt-5 border-t border-stone-200 pt-5">
          <p className="mb-4 text-sm leading-6 text-stone-600">Nur den gemeinsamen Druck-/Scan-Zugang eintragen, kein Geräte-Adminpasswort. Die Speicherung erfolgt verschlüsselt. Alle freigeschalteten Mitglieder können die Daten anschließend sehen und kopieren.</p>
          <fieldset disabled={saving} className="grid min-w-0 gap-4 md:grid-cols-2">
            <label className="min-w-0 text-sm font-medium text-stone-600">Gemeinsamer Benutzername<input required value={username} maxLength={200} onChange={event => setUsername(event.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} className={`${input} mt-2`} /></label>
            <label className="min-w-0 text-sm font-medium text-stone-600">{credentials ? "Neues gemeinsames Passwort" : "Gemeinsames Passwort"}<input required type="password" value={password} maxLength={512} onChange={event => setPassword(event.target.value)} autoComplete="new-password" autoCapitalize="off" spellCheck={false} className={`${input} mt-2`} /></label>
            <div className="flex flex-wrap gap-2 md:col-span-2">
              <button type="submit" disabled={!username.trim() || !password.trim()} className="min-h-12 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{saving ? "Wird gespeichert …" : "Für Mitglieder freigeben"}</button>
              <button type="button" onClick={() => { setEditing(false); setPassword(""); setSaveError(""); }} className={button}>Abbrechen</button>
            </div>
          </fieldset>
          {saveError && <div className="mt-4"><p role="alert" className="text-sm text-red-800">{saveError}</p><button type="button" disabled={saving} onClick={reload} className={`${button} mt-2`}>Gespeicherten Stand neu laden</button></div>}
        </form>}
      </>}
    <p role="status" aria-live="polite" className={message ? "mt-3 text-sm leading-6 text-emerald-900" : "sr-only"}>{message}</p>
  </article>;
}
