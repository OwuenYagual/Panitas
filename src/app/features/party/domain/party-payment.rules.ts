import type { PaymentStatus } from './party-settlement.model';

const transitions: Record<
  PaymentStatus,
  Partial<Record<'report' | 'confirm' | 'reset', PaymentStatus>>
> = {
  pending: { report: 'reported' },
  reported: { confirm: 'paid', reset: 'pending' },
  paid: { reset: 'pending' },
};

export function nextPaymentStatus(status: PaymentStatus, action: 'report' | 'confirm' | 'reset') {
  return transitions[status][action] ?? null;
}
