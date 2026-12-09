import { describe, it, expect } from 'vitest';
import { isRevenueOrder, invoiceAdjustmentsInRange, CONFIRMED_STATUSES } from './revenue.js';

describe('isRevenueOrder', () => {
  const unpaid = new Set(['inv1']);
  it('counts a Paid order with no invoice', () => {
    expect(isRevenueOrder({ status: 'Paid' }, unpaid)).toBe(true);
  });
  it('excludes an order linked to an unpaid invoice', () => {
    expect(isRevenueOrder({ status: 'Processing', invoiceId: 'inv1' }, unpaid)).toBe(false);
  });
  it('counts an order linked to a paid invoice', () => {
    expect(isRevenueOrder({ status: 'Paid', invoiceId: 'inv2' }, unpaid)).toBe(true);
  });
  it('excludes gifts and unconfirmed statuses', () => {
    expect(isRevenueOrder({ status: 'Paid', isGift: true }, unpaid)).toBe(false);
    expect(isRevenueOrder({ status: 'Pending' }, unpaid)).toBe(false);
    expect(CONFIRMED_STATUSES).toEqual(['Paid', 'Processing', 'Shipped', 'Delivered']);
  });
});

describe('invoiceAdjustmentsInRange', () => {
  const paid = [
    { paidAt: 100, adjustmentsTotal: -50 },
    { paidAt: 200, adjustmentsTotal: 30 },
    { paidAt: 300, adjustmentsTotal: 7 },
  ];
  it('sums only paidAt within [start, end)', () => {
    expect(invoiceAdjustmentsInRange(paid, 100, 300)).toBe(-20);
    expect(invoiceAdjustmentsInRange(paid, 0, 1000)).toBe(-13);
    expect(invoiceAdjustmentsInRange([], 0, 10)).toBe(0);
  });
});
