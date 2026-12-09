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

  it('packing slip prints a Discount row for a legacy order discount', () => {
    const html = buildPackingSlipHtml(order({ discount: 500 }));
    expect(html).toContain('>Discount<');
    expect(html).toContain('-');
    expect(buildPackingSlipHtml(order())).not.toContain('>Discount<');
  });

  const mockData = (orders, invoices) => {
    const none = [];
    useQuery.mockImplementation((ref) => {
      if (ref === 'orders.list') return orders;
      if (ref === 'invoices.list') return invoices;
      return none;
    });
  };

  it('a partner sees the invoice badge', () => {
    useAdmin.mockReturnValue({ adminToken: 't', adminRole: 'partner', hasPermission: (p) => p === 'orders' });
    mockData([order({ status: 'Paid' })], [{ _id: 'inv1', number: 'INV-2026-0001', status: 'paid', entity: { name: 'Club' } }]);
    render(<MemoryRouter><AdminOrders /></MemoryRouter>);
    expect(screen.getByText('INV-2026-0001').closest('a')).toHaveAttribute('href', '/admin/invoices/inv1');
  });

  it('falls back to a neutral Invoice badge while the invoice is unknown and hides controls', async () => {
    mockData([order()], undefined);
    const user = userEvent.setup();
    render(<MemoryRouter><AdminOrders /></MemoryRouter>);
    expect(screen.getByText('Invoice').closest('a')).toHaveAttribute('href', '/admin/invoices/inv1');
    await user.click(screen.getByText('ORD-1'));
    expect(screen.queryByRole('button', { name: /^Processing$/ })).not.toBeInTheDocument();
  });

  it('a paid-invoice linked order shows Processing, Shipped and Delivered but no gift/delete', async () => {
    useAdmin.mockReturnValue({ adminToken: 't', adminRole: 'partner', hasPermission: (p) => p === 'orders' });
    mockData([order({ status: 'Paid' })], [{ _id: 'inv1', number: 'INV-2026-0001', status: 'paid', entity: { name: 'Club' } }]);
    const user = userEvent.setup();
    render(<MemoryRouter><AdminOrders /></MemoryRouter>);
    await user.click(screen.getByText('ORD-1'));
    for (const n of ['Processing', 'Shipped', 'Delivered']) {
      expect(screen.getByRole('button', { name: new RegExp(`^${n}$`) })).toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: /^Delete$/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Mark as Gift')).not.toBeInTheDocument();
  });

  describe('refund and bulk controls', () => {
    const paidInvoice = [{ _id: 'inv1', number: 'INV-2026-0001', status: 'paid', entity: { name: 'Club' } }];

    it('refunds a linked order on NabooPay without calling updateStatus and says so', async () => {
      const calls = {};
      useMutation.mockImplementation((ref) => (calls[ref] ??= vi.fn().mockResolvedValue(null)));
      const refund = vi.fn().mockResolvedValue({});
      useAction.mockImplementation((ref) => (ref === 'n.r' ? refund : vi.fn()));
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
      mockData([order({ status: 'Paid', naboopayOrderId: 'nb1', invoiceSource: 'code' })], paidInvoice);
      const user = userEvent.setup();
      render(<MemoryRouter><AdminOrders /></MemoryRouter>);
      await user.click(screen.getByText('ORD-1'));
      await user.click(screen.getByRole('button', { name: /^Refund$/ }));
      expect(refund).toHaveBeenCalled();
      expect(calls['o.us']).not.toHaveBeenCalled();
      expect(alertSpy).toHaveBeenCalledTimes(1);
      expect(alertSpy).toHaveBeenCalledWith('Refunded on NabooPay. The order stays on its invoice.');
    });

    it('shows no Refund button for a linked order without a NabooPay transaction, an Invoiced one, ', async () => {
      const user = userEvent.setup();
      for (const o of [
        order({ status: 'Paid' }),
        order({ status: 'Invoiced', naboopayOrderId: 'nb1' }),
      ]) {
        mockData([o], paidInvoice);
        const { unmount } = render(<MemoryRouter><AdminOrders /></MemoryRouter>);
        await user.click(screen.getByText('ORD-1'));
        expect(screen.queryByRole('button', { name: /^Refund$/ })).not.toBeInTheDocument();
        unmount();
      }
    });

    it('shows Refund for a manually linked Paid order that has a NabooPay transaction (paid twice)', async () => {
      mockData([order({ status: 'Paid', naboopayOrderId: 'nb1', invoiceSource: 'manual' })], paidInvoice);
      const user = userEvent.setup();
      render(<MemoryRouter><AdminOrders /></MemoryRouter>);
      await user.click(screen.getByText('ORD-1'));
      expect(screen.getByRole('button', { name: /^Refund$/ })).toBeInTheDocument();
    });

    it('does not offer Invoiced in the bulk status list but keeps it in the filters', async () => {
      mockData([order({ status: 'Pending Payment', invoiceId: undefined })], []);
      const user = userEvent.setup();
      render(<MemoryRouter><AdminOrders /></MemoryRouter>);
      await user.click(screen.getAllByRole('checkbox')[0]);
      const select = screen.getByDisplayValue('Change status to...');
      expect([...select.options].map((o) => o.value)).not.toContain('Invoiced');
      expect(screen.getByRole('option', { name: 'Invoiced' })).toBeInTheDocument();
    });

    it('lets a partner with the invoices permission add orders to an invoice', async () => {
      useAdmin.mockReturnValue({ adminToken: 't', adminRole: 'partner', hasPermission: (p) => p === 'invoices' || p === 'orders' });
      mockData([order({ status: 'Paid', invoiceId: undefined })], []);
      const user = userEvent.setup();
      render(<MemoryRouter><AdminOrders /></MemoryRouter>);
      await user.click(screen.getAllByRole('checkbox')[0]);
      expect(screen.getByRole('button', { name: /Add to invoice/ })).toBeInTheDocument();
    });
  });
});
