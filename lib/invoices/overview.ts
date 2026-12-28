import { invoiceIsOpen, invoiceIsOverdue, type InvoiceState } from './billing.ts';
import { paymentDeadline } from './deadline.ts';

export type InvoiceFilter = {
  scope: 'open' | 'overdue' | 'today' | 'paid' | 'future' | 'all';
  month: string;
  member: string;
  search: string;
};

export const initialFilter: InvoiceFilter = { scope: 'open', month: 'all', member: 'all', search: '' };
const monthFormat = new Intl.DateTimeFormat('de-AT', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const monthLabel = (month: string) => monthFormat.format(new Date(month + 'T12:00:00Z'));
export function dueLabel(date: string) {
  const deadline = paymentDeadline(date);
  const format = (day: string) => day.split('-').reverse().join('.');
  return 'Zahlbar bis ' + format(deadline) + (date === deadline ? '' : ' (Original: ' + format(date) + ')');
}

export function byDeadline(a: InvoiceState, b: InvoiceState) {
  return paymentDeadline(a.due_date).localeCompare(paymentDeadline(b.due_date)) ||
    a.billing_month.localeCompare(b.billing_month);
}

type Bill = InvoiceState & { member_id: string; invoice_number: string | null };
type Tenant = { id: string; name: string; billing_name?: string | null; office_name?: string | null };

export function matchesScope(invoice: InvoiceState, scope: InvoiceFilter['scope'], today: string) {
  switch (scope) {
    case 'open': return invoiceIsOpen(invoice, today);
    case 'today': return invoiceIsOpen(invoice, today) && paymentDeadline(invoice.due_date) === today;
    case 'overdue': return invoiceIsOverdue(invoice, today);
    case 'paid': return invoice.status === 'paid';
    case 'future': return invoice.status === 'final' && invoice.issue_date > today;
    case 'all': return invoice.status !== 'cancelled';
  }
}

export function groupInvoices<I extends Bill, M extends Tenant>(
  invoices: I[], members: M[], filter: InvoiceFilter, today: string,
) {
  const tenants = new Map(members.map(m => [m.id, m]));
  const groups = new Map<string, { member: M; invoices: I[]; open: I[] }>();
  const terms = filter.search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  for (const invoice of invoices) {
    const member = tenants.get(invoice.member_id);
    if (!member || invoice.status === 'cancelled' || (filter.member !== 'all' && filter.member !== member.id)) continue;
    let group = groups.get(member.id);
    if (!group) {
      group = { member, invoices: [], open: [] };
      groups.set(member.id, group);
    }
    // The person's balance must not depend on a month, text search or status filter.
    if (invoiceIsOpen(invoice, today)) group.open.push(invoice);
    if (!matchesScope(invoice, filter.scope, today) || (filter.month !== 'all' && invoice.billing_month !== filter.month)) continue;
    if (terms.length) {
      const text = [invoice.invoice_number, member.name, member.billing_name, member.office_name,
        invoice.billing_month, monthLabel(invoice.billing_month)].join(' ').toLowerCase();
      if (!terms.every(term => text.includes(term))) continue;
    }
    group.invoices.push(invoice);
  }
  const ordered = [...groups.values()].filter(group => group.invoices.length);
  const newestFirst = filter.scope === 'paid' || filter.scope === 'all';
  const compare = (a: I, b: I) => newestFirst ? b.billing_month.localeCompare(a.billing_month) : byDeadline(a, b);
  for (const group of ordered) {
    group.invoices.sort(compare);
    group.open.sort(byDeadline);
  }
  return ordered.sort((a, b) => compare(a.invoices[0], b.invoices[0]) || a.member.name.localeCompare(b.member.name, 'de-AT'));
}
