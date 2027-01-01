import assert from 'node:assert/strict';
import { getFieldCatalogEntry, type InvoiceRenderData } from './invoiceFieldCatalog';
import { placeFnb } from './invoiceFnb';

const data: InvoiceRenderData = {
    guestName: 'G', guestEmail: '', checkIn: '2027-01-01', checkOut: '2027-01-03', nights: 2, pricePerNight: 100,
    currencySymbol: '$', subtotal: 200, advancePayment: 0, advancePaymentDate: '', balanceDue: 250, unitName: 'Double',
};
const f = (key: string, isRepeating = false) => ({ key, isRepeating });
const print = (key: string, d: InvoiceRenderData) => getFieldCatalogEntry(key)!.resolve(d);

const other = placeFnb(data, 50, [f('tableTotal', true), f('other'), f('summaryTotal')], undefined, 20);
assert.equal(other.lineItems, undefined);
assert.match(print('other', other.data), /50/);
assert.match(print('subTotal', other.data), /200/);
assert.match(print('summaryTotal', other.data), /250/);

const row = placeFnb(data, 50, [f('tableTotal', true), f('subTotal'), f('summaryTotal')], undefined, 20);
assert.deepEqual(row.lineItems!.map((r) => [r.unitName, r.rowTotal]), [['Double', 200], ['Food & beverage', 50]]);
assert.match(print('subTotal', row.data), /250/);
assert.match(print('summaryTotal', row.data), /250/);

const totalOnly = placeFnb(data, 50, [f('subTotal'), f('summaryTotal')], undefined, 20);
assert.match(print('subTotal', totalOnly.data), /200/);
assert.match(print('summaryTotal', totalOnly.data), /250/);

assert.match(print('subTotal', placeFnb(data, 50, [f('subTotal')]).data), /250/);
assert.equal(placeFnb(data, 0, [f('other')]).data, data);
assert.equal(print('other', data), '-');
console.log('invoiceFnb: ALL PASS');
