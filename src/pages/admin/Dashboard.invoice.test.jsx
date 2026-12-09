import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useQuery } from 'convex/react';
import { getFunctionName } from 'convex/server';
import { api } from '../../../convex/_generated/api';
import AdminDashboard from './Dashboard';
import { useAdmin } from '../../context/AdminContext';

vi.mock('convex/react', () => ({ useQuery: vi.fn(), useMutation: vi.fn() }));
vi.mock('../../context/AdminContext', () => ({ useAdmin: vi.fn() }));
vi.mock('recharts', () => ({
  BarChart: ({ children }) => <div>{children}</div>, Bar: () => null, XAxis: () => null,
  YAxis: () => null, Tooltip: () => null, Cell: () => null,
  ResponsiveContainer: ({ children }) => <div>{children}</div>,
}));

describe('Dashboard with invoices', () => {
  it('adds paid invoice adjustments to Total Revenue', () => {
    useAdmin.mockReturnValue({ adminToken: 't', hasPermission: () => true });
    const data = new Map([
      [getFunctionName(api.products.list), []],
      [getFunctionName(api.orders.list), [{
        _id: 'o1', orderId: 'ORD-1', status: 'Paid', total: 319500, invoiceId: 'inv1',
        createdAt: Date.now(), items: [], customer: { name: 'A' },
      }]],
      [getFunctionName(api.invoices.dashboardSummary), {
        paid: [{ paidAt: Date.now(), adjustmentsTotal: -26950 }], unpaidInvoiceIds: [],
      }],
    ]);
    useQuery.mockImplementation((ref) => data.get(getFunctionName(ref)));
    render(<MemoryRouter><AdminDashboard /></MemoryRouter>);
    const label = screen.getAllByText('Total Revenue')[0];
    const text = label.parentElement.textContent.replace(/\s/g, ' ');
    expect(text).toContain('292 550 CFA');
  });
});
