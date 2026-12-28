import { invoiceIsOpen, invoiceIsOverdue, type InvoiceState } from './billing.ts';
import { paymentDeadline } from './deadline.ts';

// Presentation only: never infer a payment from a date or alter invoice state.
export function invoiceStatus(invoice: InvoiceState, today: string) {
  if (invoice.status === 'paid') return {
    label: 'Bezahlt', icon: 'check',
    badge: 'border-emerald-200 bg-emerald-100 text-emerald-900',
    surface: 'border-emerald-200 border-l-emerald-600 bg-emerald-50/60',
  } as const;
  if (invoiceIsOverdue(invoice, today)) return {
    label: 'Überfällig', icon: 'alert',
    badge: 'border-red-200 bg-red-100 text-red-900',
    surface: 'border-red-200 border-l-red-600 bg-red-50/60',
  } as const;
  if (invoiceIsOpen(invoice, today) && paymentDeadline(invoice.due_date) === today) return {
    label: 'Heute fällig', icon: 'clock',
    badge: 'border-orange-200 bg-orange-100 text-orange-900',
    surface: 'border-orange-200 border-l-orange-500 bg-orange-50/60',
  } as const;
  if (invoice.status === 'final') return {
    label: invoiceIsOpen(invoice, today) ? 'Ausgestellt' : 'Vorausrechnung', icon: 'file',
    badge: 'border-sky-200 bg-sky-50 text-sky-900',
    surface: 'border-sky-200 border-l-sky-500 bg-sky-50/50',
  } as const;
  return {
    label: invoice.status === 'draft' ? 'Entwurf' : invoice.status === 'cancelled' ? 'Storniert' : 'Status unbekannt', icon: 'file',
    badge: 'border-stone-200 bg-stone-100 text-stone-700',
    surface: 'border-stone-200 border-l-stone-300 bg-white',
  } as const;
}
