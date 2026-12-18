import { expect, it } from 'vitest';
import { nextPaymentStatus } from './party-payment.rules';

it('solo recorre las transiciones de pago admitidas', () => {
  expect(nextPaymentStatus('pending', 'report')).toBe('reported');
  expect(nextPaymentStatus('reported', 'confirm')).toBe('paid');
  expect(nextPaymentStatus('reported', 'reset')).toBe('pending');
  expect(nextPaymentStatus('paid', 'reset')).toBe('pending');
  expect(nextPaymentStatus('pending', 'confirm')).toBeNull();
  expect(nextPaymentStatus('reported', 'report')).toBeNull();
  expect(nextPaymentStatus('paid', 'report')).toBeNull();
});
