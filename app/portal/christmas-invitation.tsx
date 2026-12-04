"use client";

import { useEffect, useId, useRef } from "react";
import { CalendarDays, Check, Clock3, Heart, MapPin, X } from "lucide-react";
import styles from "./christmas-invitation.module.css";

/** Presentation only. Opening and acknowledgement belong to the portal caller. */
export function ChristmasInvitation({ open, onClose, onConfirm = onClose, saving = false, error = '' }: {
  open: boolean; onClose: () => void; onConfirm?: () => void; saving?: boolean; error?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <div className={styles.card}>
        <header className={styles.hero}>
          <button type="button" className={styles.close} aria-label="Schließen" onClick={onClose} autoFocus>
            <X size={20} aria-hidden="true" />
          </button>
          <ChristmasScene />
          <div className={styles.heading}>
            <p className={styles.hosts}>IMMO-KREDIT <span>×</span> AUFELD21</p>
            <h2 id={titleId}><span>Einladung zur</span>Weihnachtsfeier</h2>
            <p className={styles.heroNote}>Ein bisschen Weihnachtszauber. Zusammen.</p>
          </div>
          <svg className={styles.snowbank} viewBox="0 0 640 30" preserveAspectRatio="none" aria-hidden="true"><path d="M0 17 Q90 36 190 17 T390 15 T640 17 V30 H0Z" fill="#fff" /></svg>
        </header>

        <div className={styles.content}>
          <p className={styles.intro}><strong>Immo-Kredit &amp; AUFELD21</strong> laden euch herzlich zu einer kleinen, gemütlichen Weihnachtsfeier ein!</p>

          <div className={styles.ticket}>
            <div className={styles.when}>
              <div><CalendarDays size={20} aria-hidden="true" /><span>Datum<strong><time dateTime="2027-01-08">08.01.2027</time></strong></span></div>
              <div><Clock3 size={20} aria-hidden="true" /><span>Uhrzeit<strong><time dateTime="2027-01-08T15:30:00+01:00">15:30 Uhr</time></strong></span></div>
            </div>
            <div className={styles.where}><MapPin size={20} aria-hidden="true" /><span>Aufeldstraße 21, 4050 Traun</span></div>
          </div>

          <p className={styles.details}>Für Getränke und Snacks ist gesorgt. Das Einzige, was ihr mitbringen müsst, ist <strong>gute Laune!</strong> <span aria-hidden="true">🥂</span></p>
          <p className={styles.signoff}>Wir freuen uns auf einen schönen gemeinsamen Nachmittag mit euch! <Heart size={16} aria-hidden="true" /></p>

          {error && <p className={styles.error} role="alert">{error}</p>}
          <button type="button" className={styles.confirm} onClick={onConfirm} disabled={saving} aria-busy={saving}><Check size={19} aria-hidden="true" />{saving ? 'Wird gespeichert …' : 'Einladung gelesen'}</button>
          <p className={styles.footnote}>Ein kleiner Anlass. Eine schöne gemeinsame Zeit.</p>
        </div>
      </div>
    </dialog>
  );
}

function ChristmasScene() {
  return (
    <svg className={styles.scene} viewBox="0 0 640 252" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {/* A little illustrated winter scene, kept as a lightweight vector. */}
      <path d="M-15 0 Q150 71 320 12 Q470 72 655 0" fill="none" stroke="#9db5a2" strokeWidth="1.5" opacity=".55" />
      <g fill="#f9d783" stroke="#f9d783" strokeWidth="1.5">
        <path d="M88 25v15M172 33v18M304 18v19M407 32v17M535 27v18" />
        <circle cx="88" cy="44" r="4" /><circle cx="172" cy="55" r="4" /><circle cx="304" cy="41" r="4" /><circle cx="407" cy="53" r="4" /><circle cx="535" cy="49" r="4" />
      </g>
      <g fill="#fff" opacity=".55">
        <circle cx="32" cy="75" r="2" /><circle cx="113" cy="101" r="1.5" /><circle cx="211" cy="52" r="1.5" /><circle cx="352" cy="61" r="2" /><circle cx="476" cy="91" r="2" /><circle cx="604" cy="108" r="2" /><circle cx="584" cy="180" r="1.5" /><circle cx="159" cy="203" r="2" /><circle cx="18" cy="186" r="1.5" /><circle cx="428" cy="219" r="2" />
      </g>
      <g fill="none" stroke="#f3d9a1" strokeWidth="1.8" strokeLinecap="round">
        <path d="M40 118v12m-6-6h12M589 65v12m-6-6h12M122 67v8m-4-4h8M513 178v8m-4-4h8" />
        <path d="m481 43 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z" fill="#f3d9a1" stroke="none" />
      </g>
      <g className={styles.tree} transform="translate(26 142) rotate(-8 44 43)">
        <rect x="39" y="69" width="10" height="24" rx="3" fill="#ad7651" />
        <path d="M44 4 21 38h12L11 62h16L4 84q40 13 80 0L61 62h16L55 38h12Z" fill="#89b997" />
        <path d="m44-8 3 8 9 1-7 6 2 9-7-5-7 5 2-9-7-6 9-1Z" fill="#f9d783" />
        <path d="M23 51q21 13 42 0M14 73q30 11 60 0" fill="none" stroke="#f4e3b6" strokeWidth="2" />
        <circle cx="32" cy="64" r="2.3" fill="#193e30" /><circle cx="53" cy="64" r="2.3" fill="#193e30" />
        <path d="M38 69q5 6 10 0" fill="none" stroke="#193e30" strokeWidth="2" strokeLinecap="round" />
        <ellipse cx="25" cy="69" rx="4.3" ry="2.5" fill="#edac9e" /><ellipse cx="60" cy="69" rx="4.3" ry="2.5" fill="#edac9e" />
        <circle cx="43" cy="29" r="3" fill="#d66b58" /><circle cx="56" cy="80" r="3" fill="#d66b58" />
      </g>
      <g className={styles.gifts} transform="translate(535 169) rotate(8 35 33)">
        <rect x="3" y="30" width="53" height="42" rx="5" fill="#d97264" /><rect y="24" width="59" height="12" rx="3" fill="#e58c7b" />
        <path d="M29 25v47" stroke="#f5d894" strokeWidth="8" />
        <path d="M29 25C7 26 6 5 18 10q8 3 11 15Zm0 0C51 26 51 5 39 10q-8 3-10 15Z" fill="none" stroke="#f5d894" strokeWidth="3" />
        <rect x="43" y="49" width="34" height="26" rx="3" fill="#f5d894" /><path d="M60 49v26" stroke="#cf6558" strokeWidth="5" />
      </g>
      <path d="M622 115c-5-16-18-8-10 2l10 10 10-10c8-10-5-18-10-2Z" fill="#e58c7b" opacity=".9" />
    </svg>
  );
}
