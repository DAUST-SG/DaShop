import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useQuery, useMutation } from 'convex/react';
import AddItemsPanel from './AddItemsPanel';

vi.mock('convex/react', () => ({ useQuery: vi.fn(), useMutation: vi.fn() }));

const products = [
  {
    _id: 'p1', name: 'Hoodie', price: 12000, salePrice: 10000, isActive: true,
    colors: [{ name: 'Black', hex: '#000' }], sizes: ['S', 'M'],
    logos: [{ id: 'l1', name: 'DAUST', positions: ['front'] }],
  },
  { _id: 'p2', name: 'Old Tee', price: 5000, isActive: false },
];

describe('AddItemsPanel', () => {
  let addItems;
  beforeEach(() => {
    addItems = vi.fn().mockResolvedValue({ added: 5 });
    useMutation.mockReturnValue(addItems);
    useQuery.mockImplementation((_fn, args) => (args === 'skip' ? undefined : products));
  });

  it('does not load products until opened', () => {
    render(<AddItemsPanel adminToken="t" invoiceId="inv1" />);
    expect(useQuery).toHaveBeenLastCalledWith(expect.anything(), 'skip');
  });

  it('adds a configured line to the invoice with the chosen options', async () => {
    const user = userEvent.setup();
    render(<AddItemsPanel adminToken="t" invoiceId="inv1" />);
    await user.click(screen.getByRole('button', { name: /add items/i }));

    expect(screen.queryByRole('option', { name: /Old Tee/ })).toBeNull();
    await user.selectOptions(screen.getByLabelText('Product'), 'p1');
    const qty = screen.getByLabelText('Quantity');
    await user.clear(qty);
    await user.type(qty, '5');
    await user.selectOptions(screen.getByLabelText('Color'), 'Black');
    await user.selectOptions(screen.getByLabelText('Size'), 'M');
    await user.selectOptions(screen.getByLabelText('Front logo'), 'DAUST');
    await user.click(screen.getByRole('button', { name: /add line/i }));

    expect(screen.getByText('5x Hoodie')).toBeInTheDocument();
    expect(screen.getByText(/Adds/).textContent.replace(/\s/g, ' ')).toContain('50 000 CFA');

    await user.click(screen.getByRole('button', { name: /add to invoice/i }));
    expect(addItems).toHaveBeenCalledWith({
      adminToken: 't',
      invoiceId: 'inv1',
      items: [{ productId: 'p1', qty: 5, color: 'Black', size: 'M', frontLogo: 'DAUST' }],
    });
    expect(screen.getByRole('button', { name: /add items/i })).toBeInTheDocument();
  });

  it('reports a server error and keeps the lines', async () => {
    addItems.mockRejectedValue(new Error('limit reached'));
    const onError = vi.fn();
    const user = userEvent.setup();
    render(<AddItemsPanel adminToken="t" invoiceId="inv1" onError={onError} />);
    await user.click(screen.getByRole('button', { name: /add items/i }));
    await user.selectOptions(screen.getByLabelText('Product'), 'p1');
    await user.click(screen.getByRole('button', { name: /add line/i }));
    await user.click(screen.getByRole('button', { name: /add to invoice/i }));
    expect(onError).toHaveBeenLastCalledWith(expect.stringMatching(/limit reached|went wrong/i));
    expect(screen.getByText('1x Hoodie')).toBeInTheDocument();
  });
});
