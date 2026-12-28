import test from 'node:test';
import assert from 'node:assert/strict';
import { groupInvoices, initialFilter, monthLabel, dueLabel } from './overview.ts';
import { invoiceStatus } from './status.ts';
import { paymentDeadline } from './deadline.ts';

const today = '2026-12-28';
const members = [{ id: 'm', name: 'Max', billing_name: 'Studio' }, { id: 'n', name: 'Test' }];
const jan = { member_id: 'm', invoice_number: 'TEST-123', billing_month: '2027-01-01', issue_date: '2026-12-25', due_date: '2027-01-10', status: 'final' };
const dec = { ...jan, billing_month: '2026-12-01', invoice_number: 'TEST-122', due_date: '2026-12-10', issue_date: '2026-11-25', status: 'paid' };
const late = { ...dec, member_id: 'n', status: 'final', invoice_number: 'TEST-121' };

test('default shows next month in December, filtered totals stay honest and payment removes only selected bill', () => {
  const rows = [jan, dec, late, { ...jan, status: 'cancelled' }];
  const select = (filters = {}) => groupInvoices(rows, members, { ...initialFilter, ...filters }, today);
  assert.deepEqual(select().map(g => g.invoices), [[late], [jan]]);
  assert.deepEqual(select({ scope: 'overdue' })[0].invoices, [late]);
  assert.deepEqual(select({ month: jan.billing_month, search: 'studio 123' })[0].invoices, [jan]);
  assert.deepEqual(select({ scope: 'paid', member: 'm' })[0].open, [jan]);
  assert.deepEqual(select({ scope: 'today' }), []);
  assert.equal(monthLabel(jan.billing_month), 'Jänner 2027');
  assert.match(dueLabel(jan.due_date), /11\.01\.2027.*10\.01\.2027/);
  rows[0] = { ...jan, status: 'paid' };
  assert.deepEqual(select().map(g => g.invoices), [[late]]);
  assert.deepEqual(select({ scope: 'paid' })[0].invoices, [rows[0], dec]);
  assert.deepEqual(select({ scope: 'paid' })[0].open, []);
});
test('existing Sunday original, weekend and holiday chains', () => {
  assert.equal(invoiceStatus(jan, '2027-01-10').label, 'Ausgestellt');
  assert.equal(invoiceStatus(jan, '2027-01-11').label, 'Heute fällig');
  assert.equal(invoiceStatus(jan, '2027-01-12').label, 'Überfällig');
  assert.equal(paymentDeadline('2026-12-25'), '2026-12-28');
  assert.equal(paymentDeadline('2027-03-27'), '2027-03-30');
  assert.equal(paymentDeadline('2027-05-06'), '2027-05-07');
  assert.equal(paymentDeadline('2027-05-17'), '2027-05-18');
  assert.equal(paymentDeadline('2027-05-27'), '2027-05-28');
  assert.equal(paymentDeadline('2027-01-11'), '2027-01-11');
});
