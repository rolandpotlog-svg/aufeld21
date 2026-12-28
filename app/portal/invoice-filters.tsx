import { Search } from 'lucide-react';
import { initialFilter, monthLabel, type InvoiceFilter } from '@/lib/invoices/overview';

type Scope = InvoiceFilter['scope'];
const scopes: Record<Scope, string> = {
  open: 'Alle offenen Rechnungen', today: 'Heute fällig', overdue: 'Überfällig',
  paid: 'Bezahlt', future: 'Vorausrechnungen', all: 'Gesamtes Archiv',
};
const field = 'mt-1 h-11 min-w-0 w-full rounded-xl border border-stone-300 bg-white px-3 text-base font-normal text-stone-900 focus:border-emerald-700 sm:text-sm';

export function InvoiceFilters({ filter, onChange, members, months, counts, outstanding }: {
  filter: InvoiceFilter;
  onChange: (next: InvoiceFilter) => void;
  members: { id: string; name: string; billing_name?: string | null; office_name?: string | null }[];
  months: string[];
  counts: Record<'open' | 'today' | 'overdue' | 'paid', number>;
  outstanding: string;
}) {
  const tiles = [
    ['open', 'Offen', 'text-sky-800', outstanding + ' ausständig'],
    ['today', 'Heute fällig', 'text-orange-800', 'Zahlungsfrist endet heute'],
    ['overdue', 'Überfällig', 'text-red-700', 'Zahlungsfrist abgelaufen'],
    ['paid', 'Bezahlt', 'text-emerald-800', 'Eingang bestätigt'],
  ] as const;
  const filtered = filter.month !== 'all' || filter.member !== 'all' || filter.search.trim() !== '';
  return <>
    <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4" aria-label="Alle Rechnungen nach Status">
      {tiles.map(([scope, label, color, hint]) => {
        const active = !filtered && filter.scope === scope;
        return <button key={scope} type="button" aria-pressed={active}
          onClick={() => onChange({ ...initialFilter, scope })}
          className={`min-w-0 rounded-2xl border p-3 text-left sm:p-4 ${active
            ? 'border-emerald-700 bg-emerald-50/50 ring-1 ring-emerald-700'
            : 'border-stone-200 bg-white hover:bg-stone-50'}`}>
          <span className="block text-sm font-medium text-stone-700">{label}</span>
          <span className={`mt-1 block text-2xl font-semibold tabular-nums ${color}`}>{counts[scope]}</span>
          <span className="mt-1 block text-xs text-stone-600">{hint}</span>
        </button>;
      })}
    </div>
    <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-xl font-semibold">Rechnungen nach Person</h3>
      {(filtered || filter.scope !== 'open') && <button type="button" className="min-h-11 text-sm font-semibold text-emerald-800 hover:underline"
        onClick={() => onChange(initialFilter)}>Alle offenen anzeigen</button>}
    </div>
    <div className="mt-3 grid gap-3 text-sm font-medium text-stone-700 sm:grid-cols-2 xl:grid-cols-4">
      <label className="min-w-0">Status
        <select className={field} value={filter.scope} onChange={event => onChange({ ...filter, scope: event.target.value as Scope })}>
          {Object.entries(scopes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label className="min-w-0">Leistungsmonat
        <select className={field} value={filter.month} onChange={event => onChange({ ...filter, month: event.target.value })}>
          <option value="all">Alle Monate</option>
          {months.map(month => <option key={month} value={month}>{monthLabel(month)}</option>)}
        </select>
      </label>
      <label className="min-w-0">Mieter
        <select className={field} value={filter.member} onChange={event => onChange({ ...filter, member: event.target.value })}>
          <option value="all">Alle Mieter</option>
          {members.map(m => <option key={m.id} value={m.id}>{m.billing_name || m.name}{m.office_name ? ' · ' + m.office_name : ''}</option>)}
        </select>
      </label>
      <label className="min-w-0">Suche
        <span className="relative block"><Search aria-hidden="true" size={16} className="absolute left-3 top-4.5 text-stone-500" />
          <input type="search" value={filter.search} placeholder="Name oder Rechnungsnr." className={field + ' pl-9'}
            onChange={event => onChange({ ...filter, search: event.target.value })} />
        </span>
      </label>
    </div>
  </>;
}
