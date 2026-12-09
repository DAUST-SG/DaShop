import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ProfitPanel from './ProfitPanel';

// formatPrice uses locale spaces (narrow nbsp); compare with plain spaces.
const text = (t) => (_, el) => el?.children.length === 0 && el.textContent.replace(/\s/g, ' ') === t;

const summary = {
  ordersTotal: 300000,
  adjustmentLines: [{ id: 'a', label: 'Bulk discount', amount: -7450 }],
  total: 292550,
};

describe('ProfitPanel', () => {
  it('shows profit and margin when cost is complete', () => {
    render(<ProfitPanel summary={summary} cost={{ cost: 180000, unknownItems: 0 }} />);
    expect(screen.getByText(text('112 550 CFA'))).toBeInTheDocument();
    expect(screen.getByText('38.5%')).toBeInTheDocument();
    expect(screen.getByText('Bulk discount')).toBeInTheDocument();
    expect(screen.queryByText(/Cost unknown/)).toBeNull();
  });

  it('prefixes profit with ≥ and warns when cost is unknown', () => {
    render(<ProfitPanel summary={summary} cost={{ cost: 100000, unknownItems: 3 }} />);
    expect(screen.getByText(text('≥ 192 550 CFA'))).toBeInTheDocument();
    expect(screen.getByText('Cost unknown for 3 items')).toBeInTheDocument();
  });

  it('hides cost rows when cost is null', () => {
    render(<ProfitPanel summary={summary} cost={null} />);
    expect(screen.getByText(text('292 550 CFA'))).toBeInTheDocument();
    expect(screen.queryByText(/Profit/)).toBeNull();
  });
});
