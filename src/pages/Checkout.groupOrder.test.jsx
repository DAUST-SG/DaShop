import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useMutation, useAction, useQuery } from 'convex/react';
import { CartProvider } from '../context/CartContext';
import { AuthProvider } from '../context/AuthContext';
import Checkout from './Checkout';
import OrderSuccess from './OrderSuccess';

vi.mock('convex/react', () => ({
  useQuery: vi.fn(),
  useMutation: vi.fn(),
  useAction: vi.fn(),
}));

const checkCode = vi.fn();
const placeOrder = vi.fn();
const originalLocation = window.location;

function renderCheckout() {
  localStorage.setItem(
    'lifeAtDaust.cart.v2',
    JSON.stringify([{ id: 'p1', name: 'Hoodie', price: 10000, qty: 1, image: '/x.png' }])
  );
  return render(
    <MemoryRouter initialEntries={['/checkout']}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path="/checkout" element={<Checkout />} />
            <Route path="/order/success/:orderId" element={<div>SUCCESS PAGE</div>} />
          </Routes>
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

async function applyCode(user, code = 'ABC234') {
  await user.click(screen.getByRole('button', { name: /group order code/i }));
  await user.type(screen.getByPlaceholderText(/enter group code/i), code);
  await user.click(screen.getByRole('button', { name: /^apply$/i }));
}

describe('Checkout group order code', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    checkCode.mockReset();
    placeOrder.mockReset();
    useMutation.mockReturnValue(checkCode);
    useAction.mockReturnValue(placeOrder);
    useQuery.mockReturnValue(undefined);
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
  });

  it('applying a group code shows the banner and hides referral and coupon', async () => {
    checkCode.mockResolvedValue({ entityName: 'Robotics Club' });
    const user = userEvent.setup();
    renderCheckout();
    expect(screen.getByText('Referral Code')).toBeInTheDocument();

    await applyCode(user);

    expect(await screen.findByText(/Ordering as part of Robotics Club\. Nothing to pay now\./)).toBeInTheDocument();
    expect(checkCode).toHaveBeenCalledWith({ code: 'ABC234' });
    expect(screen.queryByText('Referral Code')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /place group order/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^remove$/i }));
    expect(screen.getByText('Referral Code')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /proceed to payment/i })).toBeInTheDocument();
  });

  it('placing a group order navigates to the success page without redirecting to payment', async () => {
    checkCode.mockResolvedValue({ entityName: 'Robotics Club' });
    placeOrder.mockResolvedValue({ orderId: 'ORD-9', invoiced: true });
    const hrefSet = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, set href(v) { hrefSet(v); } },
    });
    const user = userEvent.setup();
    renderCheckout();
    await applyCode(user);
    await screen.findByText(/Ordering as part of/);

    await user.type(screen.getByLabelText(/full name/i), 'Moussa');
    await user.type(screen.getByLabelText(/phone number/i), '771234567');
    await user.selectOptions(screen.getByLabelText(/delivery location/i), 'DAUST Campus');
    await user.click(screen.getByRole('button', { name: /place group order/i }));

    expect(await screen.findByText('SUCCESS PAGE')).toBeInTheDocument();
    expect(placeOrder).toHaveBeenCalledWith(expect.objectContaining({ invoiceCode: 'ABC234' }));
    expect(hrefSet).not.toHaveBeenCalled();
  });

  it('shows the server error for an invalid code', async () => {
    checkCode.mockResolvedValue({ error: 'Invalid or closed group code.' });
    const user = userEvent.setup();
    renderCheckout();
    await applyCode(user, 'BADBAD');
    expect(await screen.findByText('Invalid or closed group code.')).toBeInTheDocument();
    expect(screen.queryByText(/Ordering as part of/)).not.toBeInTheDocument();
  });
});

describe('OrderSuccess group order', () => {
  it('OrderSuccess shows the group order message', async () => {
    useQuery.mockReturnValue({
      orderId: 'ORD-9', status: 'Invoiced', total: 10000, createdAt: 1,
      groupOrder: { entityName: 'Robotics Club' },
    });
    render(
      <MemoryRouter initialEntries={['/order/success/ORD-9']}>
        <CartProvider>
          <Routes>
            <Route path="/order/success/:orderId" element={<OrderSuccess />} />
          </Routes>
        </CartProvider>
      </MemoryRouter>
    );
    await waitFor(() =>
      expect(screen.getByText("Your order was added to Robotics Club's group order.")).toBeInTheDocument()
    );
  });

  it('falls back to a generic message when the group name is missing', async () => {
    useQuery.mockReturnValue({ orderId: 'ORD-9', status: 'Invoiced', total: 10000, createdAt: 1 });
    render(
      <MemoryRouter initialEntries={['/order/success/ORD-9']}>
        <CartProvider>
          <Routes>
            <Route path="/order/success/:orderId" element={<OrderSuccess />} />
          </Routes>
        </CartProvider>
      </MemoryRouter>
    );
    await waitFor(() =>
      expect(screen.getByText('Your order was added to the group order.')).toBeInTheDocument()
    );
  });
});
