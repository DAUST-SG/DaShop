import { describe, it, expect } from 'vitest';
import { errorMessage } from './errorMessage';

describe('errorMessage', () => {
  it('prefers ConvexError data', () => {
    expect(errorMessage({ data: 'This group order is full.' })).toBe('This group order is full.');
  });
  it('strips the [CONVEX ...] prefix and Server Error wrapper', () => {
    expect(errorMessage(new Error('[CONVEX M(invoices:update)] [Request ID: abc] Server Error Uncaught Error: Notes too long.\n    at handler (x.ts:1)')))
      .toBe('Notes too long.');
    expect(errorMessage(new Error('[CONVEX M(invoices:update)] Server Error'), 'Fallback')).toBe('Fallback');
    expect(errorMessage(new Error('[CONVEX M(a:b)] Something broke'))).toBe('Something broke');
  });
  it('falls back', () => {
    expect(errorMessage(null, 'Oops')).toBe('Oops');
    expect(errorMessage({})).toBe('Something went wrong.');
  });
});
