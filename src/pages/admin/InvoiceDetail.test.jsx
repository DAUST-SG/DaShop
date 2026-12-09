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
    expect(screen.queryByRole('button', { name: /remove/i })).toBeNull();
    expect(screen.queryByText(/Profit/)).toBeNull();
  });
});
