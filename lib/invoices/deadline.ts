// Austrian nationwide public holidays. Work on calendar dates, never browser time.
const fixedHolidays = new Set([
  '01-01', '01-06', '05-01', '08-15', '10-26', '11-01', '12-08', '12-25', '12-26',
]);

// Gregorian Easter (Meeus/Jones/Butcher); keep in sync with invoice_deadlines_at.sql.
function easterSunday(year: number) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}

// Idempotent: existing originals keep their printed dates, new ones already use
// the adjusted date. No reminder until the entire last working day has elapsed.
export function paymentDeadline(date: string): string {
  const day = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(day.getTime())) throw new Error('invalid_due_date');
  for (;;) {
    const iso = day.toISOString().slice(0, 10);
    const offset = (day.getTime() - easterSunday(day.getUTCFullYear())) / 86_400_000;
    if (day.getUTCDay() % 6 !== 0 && !fixedHolidays.has(iso.slice(5)) && ![1, 39, 50, 60].includes(offset)) {
      return iso;
    }
    day.setUTCDate(day.getUTCDate() + 1);
  }
}
