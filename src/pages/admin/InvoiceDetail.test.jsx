import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useQuery, useMutation } from 'convex/react';
import InvoiceDetail from './InvoiceDetail';
import { useAdmin } from '../../context/AdminContext';

vi.mock('convex/react', () => ({ useQuery: vi.fn(), useMutation: vi.fn() }));
vi.mock('../../context/AdminContext', () => ({ useAdmin: vi.fn() }));

const norm = (el) => el.textContent.replace(/\s/g, ' ');
const payload = (canEdit = true, costLines = [{ qty: 2, unitCost: 1000 }]) => ({
  invoice: {
    _id: 'inv1', number: 'INV-2026-0001', status: 'open', code: 'ABC234',
    entity: { name: 'Club Robotics' }, adjustments: [], createdAt: 1700000000000,
  },
  orders: [{
    _id: 'o1', orderId: 'ORD-1', customer: { name: 'Awa', phone: '1', location: 'x' },
    status: 'Invoiced', total: 20000, deliveryFee: 0,
    items: [{ name: 'Hoodie', qty: 2, price: 10000 }],
  }],
  summary: {},
  costLines,
  canEdit,
});

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/admin/invoices/inv1']}>
      <Routes><Route path="/admin/invoices/:id" element={<InvoiceDetail />} /></Routes>
    </MemoryRouter>
  );
}

describe('InvoiceDetail', () => {
  beforeEach(() => {
    useMutation.mockReturnValue(vi.fn());
  });

  it('updates the total live when a discount is added', async () => {
    useAdmin.mockReturnValue({ adminToken: 't', hasPermission: () => true });
    useQuery.mockReturnValue(payload());
    const user = userEvent.setup();
    renderPage();
    expect(norm(screen.getByTestId('invoice-total'))).toBe('20 000 CFA');
    await user.click(screen.getByRole('button', { name: /add adjustment/i }));
    await user.selectOptions(screen.getByLabelText('Mode'), 'percent');
    const value = screen.getByLabelText('Value');
    await user.clear(value);
    await user.type(value, '10');
    expect(norm(screen.getByTestId('invoice-total'))).toBe('18 000 CFA');
    expect(screen.getByTestId('adjustment-amount')).toHaveTextContent('-2');
  });

  it('hides edit controls for an orders-only admin', () => {
    useAdmin.mockReturnValue({ adminToken: 't', hasPermission: (p) => p === 'orders' });
    useQuery.mockReturnValue(payload(false, null));
    renderPage();
    expect(screen.getByText('INV-2026-0001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add adjustment/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /save adjustments/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /mark paid/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /add items/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /remove/i })).toBeNull();
    expect(screen.queryByText(/Profit/)).toBeNull();
  });

  it('disables Close, Mark paid and Cancel while adjustments are unsaved', async () => {
    useAdmin.mockReturnValue({ adminToken: 't', hasPermission: () => true });
    useQuery.mockReturnValue(payload());
    const user = userEvent.setup();
    renderPage();
    expect(screen.getByRole('button', { name: /mark paid/i })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: /add adjustment/i }));
    for (const name of [/^close$/i, /mark paid/i, /^cancel$/i]) {
      const b = screen.getByRole('button', { name });
      expect(b).toBeDisabled();
      expect(b).toHaveAttribute('title', 'Save adjustments first');
    }
  });

  it('confirms Mark paid with the saved server total', async () => {
    useAdmin.mockReturnValue({ adminToken: 't', hasPermission: () => true });
    const data = { ...payload(), summary: { total: 17000, lines: [] } };
    useQuery.mockReturnValue(data);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: /mark paid/i }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(norm({ textContent: confirm.mock.calls[0][0] })).toContain('17 000 CFA');
    confirm.mockRestore();
  });

  it('shows no group code or copy button when the server withholds the code', () => {
    useAdmin.mockReturnValue({ adminToken: 't', hasPermission: (p) => p === 'orders' });
    const data = payload(false, null);
    const { code: _code, ...withoutCode } = data.invoice;
    data.invoice = withoutCode;
    useQuery.mockReturnValue(data);
    renderPage();
    expect(screen.queryByText('Group code')).toBeNull();
    expect(screen.queryByRole('button', { name: /copy/i })).toBeNull();
    expect(screen.getByText(/accepting orders/i)).toBeInTheDocument();
  });

  it('shows invoice details read-only without inputs for an orders-only admin', () => {
    useAdmin.mockReturnValue({ adminToken: 't', hasPermission: (p) => p === 'orders' });
    const data = payload(false, null);
    data.invoice = { ...data.invoice, entity: { name: 'Club Robotics', contactName: 'Awa Ndiaye', phone: '770001122', email: 'a@b.sn' }, maxItems: 40, notes: 'Pay by Wave' };
    useQuery.mockReturnValue(data);
    renderPage();
    expect(screen.getByText('Invoice details')).toBeInTheDocument();
    for (const t of ['Awa Ndiaye', '770001122', 'a@b.sn', '40', 'Pay by Wave']) expect(screen.getByText(t)).toBeInTheDocument();
    expect(screen.queryByLabelText('Item limit')).toBeNull();
    expect(screen.queryByRole('button', { name: /save details/i })).toBeNull();
  });

  it('edits the details and sends null to clear the item limit and end date', async () => {
    useAdmin.mockReturnValue({ adminToken: 't', hasPermission: () => true });
    const data = payload();
    data.invoice = { ...data.invoice, maxItems: 40, closesAt: new Date('2026-12-31T23:59:59').getTime() };
    useQuery.mockReturnValue(data);
    const update = vi.fn().mockResolvedValue(null);
    useMutation.mockReturnValue(update);
    const user = userEvent.setup();
    renderPage();
    const save = screen.getByRole('button', { name: /save details/i });
    expect(save).toBeDisabled();
    await user.clear(screen.getByLabelText('Item limit'));
    await user.clear(screen.getByLabelText('End date'));
    await user.type(screen.getByLabelText('Contact name'), 'Awa');
    await user.click(save);
    expect(update).toHaveBeenCalledWith({
      adminToken: 't', id: 'inv1', entity: { name: 'Club Robotics', contactName: 'Awa' }, maxItems: null, closesAt: null,
    });
  });
});
