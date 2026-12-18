import type { PartyPhase } from './party.model';

export type PaymentStatus = 'pending' | 'reported' | 'paid';
export type CoverageScope = 'person' | 'pair' | 'bill' | 'party';
export type CoverageStatus = 'pending' | 'confirmed' | 'rejected' | 'cancelled' | 'expired';
export interface SettlementBill {
  id: string;
  title: string;
  totalCents: string;
  allocations: Record<string, string>;
}
export interface SettlementPerson {
  accountId: string;
  displayName: string;
}
export interface CoverageLine {
  billId: string;
  beneficiaryId: string;
  cents: string;
  invalidated?: boolean;
}
export interface Coverage {
  id: string;
  payerId: string;
  scope: CoverageScope;
  target: string[];
  lines: CoverageLine[];
  status: CoverageStatus;
  approvals: string[];
}
export interface SettlementRow extends SettlementPerson {
  originalCents: string;
  assignedCents: string;
  dueCents: string;
  paymentStatus: PaymentStatus;
}
export interface SettlementNotice {
  id: string;
  recipientId: string;
  actorId: string;
  kind: 'received' | 'accepted' | 'adjusted' | CoverageStatus;
  coverageId: string;
  scope: CoverageScope;
  cents: string;
  readAt: string | null;
}
export interface SettlementSnapshot {
  party: {
    id: string;
    name: string;
    ownerId: string;
    currencyCode: string;
    createdAt: string;
    finalizedAt?: string | null;
    phase: PartyPhase;
  };
  revision: string;
  billsRevision: string;
  totalCents: string;
  receivableCents: string;
  bills: SettlementBill[];
  participants: SettlementRow[];
  pairs: string[][];
  coverages: Coverage[];
  paymentHistory?: {
    accountId: string;
    status: PaymentStatus;
    amountCents: string;
    actorId: string;
    reason: string;
  }[];
}
export type SettlementAction =
  | { kind: 'payment'; accountId: string; action: 'report' | 'confirm' | 'reset' }
  | { kind: 'offer'; scope: CoverageScope; target: string[] }
  | {
      kind: 'decision';
      coverageId: string;
      action: 'accept' | 'reject' | 'cancel';
      asHost: boolean;
    }
  | { kind: 'finalize' };

export function exactMoney(cents: string, currency: string): string {
  const amount = BigInt(cents);
  return currency + ' ' + amount / 100n + '.' + String(amount % 100n).padStart(2, '0');
}
