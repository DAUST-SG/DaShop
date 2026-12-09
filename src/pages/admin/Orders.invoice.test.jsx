import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useQuery, useMutation, useAction } from 'convex/react';
import userEvent from '@testing-library/user-event';
import AdminOrders from './Orders';
import { buildPackingSlipHtml } from '../../utils/packingSlip';
import { useAdmin } from '../../context/AdminContext';

vi.mock('convex/react', () => ({ useQuery: vi.fn(), useMutation: vi.fn(), useAction: vi.fn() }));
vi.mock('../../context/AdminContext', () => ({ useAdmin: vi.fn() }));
vi.mock('../../../convex/_generated/api', () => ({
  api: {
    orders: { list: 'orders.list', updateStatus: 'o.us', bulkUpdateStatus: 'o.bus', deleteOrder: 'o.del', toggleGift: 'o.tg', updateOrderItems: 'o.uoi' },
    products: { list: 'products.list' },
    invoices: { list: 'invoices.list', linkOrders: 'invoices.linkOrders' },
    naboopay: { getTransaction: 'n.g', deleteTransaction: 'n.d', refundTransaction: 'n.r' },
  },
}));

const order = (over = {}) => ({
  _id: 'o1', orderId: 'ORD-1', customer: { name: 'Awa', phone: '221770000000', location: 'Dakar' },
  items: [{ name: 'Hoodie', qty: 1, price: 10000 }], subtotal: 10000, deliveryFee: 0, total: 10000,
  status: 'Invoiced', createdAt: 1700000000000, invoiceId: 'inv1', ...over,
});

describe('Orders invoice integration', () => {
  beforeEach(() => {
    useMutation.mockReturnValue(vi.fn());
    useAction.mockReturnValue(vi.fn());
    useAdmin.mockReturnValue({ adminToken: 't', adminRole: 'admin', hasPermission: () => true });
  });

  it('Orders shows the invoice badge and hides status buttons for an unpaid linked order', async () => {
    // Stable references: Orders calls setState inside useMemo, so fresh arrays per render would loop.
    const orders = [order()];
    const invoices = [{ _id: 'inv1', number: 'INV-2026-0001', status: 'issued', entity: { name: 'Club' } }];
    const none = [];
    useQuery.mockImplementation((ref) => {
      if (ref === 'orders.list') return orders;
      if (ref === 'invoices.list') return invoices;
      return none;
    });
    const user = userEvent.setup();
    render(<MemoryRouter><AdminOrders /></MemoryRouter>);
    const badge = screen.getAllByText('INV-2026-0001')[0].closest('a');
    expect(badge).toHaveAttribute('href', '/admin/invoices/inv1');
    await user.click(screen.getByText('ORD-1'));
    expect(screen.queryByRole('button', { name: /^Processing$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Shipped$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Delete$/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Mark as Gift')).not.toBeInTheDocument();
  });

  it('packing slip HTML escapes the customer name and has no Early Discount line', () => {
    const html = buildPackingSlipHtml(
      order({ customer: { name: '<script>x</script>', phone: '1', location: 'a&b' }, discount: 500, logoFees: 1000, couponDiscount: 200 }),
      'INV-2026-0001',
    );
    expect(html).not.toContain('<script>x</script>');
    expect(html).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(html).toContain('a&amp;b');
    expect(html).not.toContain('Early Discount');
    expect(html).toContain('Additional logo fees');
    expect(html).toContain('Coupon discount');
    expect(html).toContain('Invoice: INV-2026-0001');
  });
});
