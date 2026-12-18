import { InjectionToken } from '@angular/core';
import { WeightParticipant } from './party-weights.model';
export type BillCategory = 'restaurant' | 'arcade' | 'transport' | 'drinks' | 'other';
export type BillCharge =
  | { kind: 'none' }
  | { kind: 'tip' | 'tax'; mode: 'percent'; basisPoints: number }
  | { kind: 'tip' | 'tax'; mode: 'fixed'; fixedCents: number };
export interface BillDraft {
  title: string;
  category: BillCategory;
  baseCents: number;
  charge: BillCharge;
  includedParticipantIds?: string[] | null;
}
export interface BillAllocation {
  billId: string;
  accountId: string;
  amountCents: number;
  weightRevision: number;
}
export interface PartyBill extends BillDraft {
  id: string;
  partyId: string;
  chargeCents: number;
  totalCents: number;
  weightRevision: number;
  revision: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  allocations: BillAllocation[];
}
export interface BillNotice {
  id: string;
  partyId: string;
  recipientId: string;
  billId: string;
  billsRevision: number;
  changeKind: 'created' | 'updated' | 'deleted';
  billTitle: string;
  newShareCents: number;
  previousShareCents: number | null;
  newBalanceCents: number;
  createdAt: string;
  readAt: string | null;
}
export interface BillsSnapshot {
  partyId: string;
  ownerId: string;
  currencyCode: string;
  weightsRevision: number;
  billsRevision: number;
  participants: WeightParticipant[];
  bills: PartyBill[];
  balances: { accountId: string; amountCents: number }[];
  notices: BillNotice[];
  unreadCount: number;
}
export type BillMutation = { impactToken?: string } & (
  | {
      partyId: string;
      requestId: string;
      expectedBillsRevision: number;
      kind: 'create';
      draft: BillDraft;
    }
  | {
      partyId: string;
      requestId: string;
      expectedBillsRevision: number;
      kind: 'update';
      billId: string;
      draft: BillDraft;
    }
  | {
      partyId: string;
      requestId: string;
      expectedBillsRevision: number;
      kind: 'delete';
      billId: string;
    });
export type BillsErrorCode =
  | 'PARTY_FINALIZED'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'ROOM_NOT_FOUND'
  | 'WEIGHTS_UNCONFIRMED'
  | 'INVALID_BILL'
  | 'INVALID_REQUEST'
  | 'BILL_NOT_FOUND'
  | 'VERSION_CONFLICT'
  | 'STORAGE_UNAVAILABLE';
const TEXT: Record<BillsErrorCode, string> = {
  UNAUTHENTICATED: 'Inicia sesión para continuar.',
  PARTY_FINALIZED: 'Salida finalizada.',
  FORBIDDEN: 'No tienes permiso para esta acción.',
  ROOM_NOT_FOUND: 'No encontramos esta salida.',
  WEIGHTS_UNCONFIRMED: 'Confirma el reparto antes de agregar cuentas.',
  INVALID_BILL: 'Revisa los datos de la cuenta.',
  INVALID_REQUEST: 'No se pudo validar la operación.',
  BILL_NOT_FOUND: 'La cuenta ya no está disponible.',
  VERSION_CONFLICT: 'La cuenta cambió en otra sesión.',
  STORAGE_UNAVAILABLE: 'No se pudo guardar. Reintenta.',
};
export interface BillImpact {
  impactToken: string;
  invalidatedCoverages: string[];
  affectedTransfers?: { payerId: string; beneficiaryId: string; cents: string }[];
  resetPayments: { accountId: string; before: string; after: string }[];
  expiredOffers: string[];
}
export class BillImpactRequired extends Error {
  constructor(readonly impact: BillImpact) { super('Revisa los cambios en la liquidación.'); }
}
export class BillsError extends Error {
  constructor(readonly code: BillsErrorCode) {
    super(TEXT[code]);
    this.name = 'BillsError';
  }
}
export type BillsEvent =
  | { kind: 'snapshot'; snapshot: BillsSnapshot }
  | { kind: 'connection'; state: 'connected' | 'reconnecting' | 'offline' }
  | { kind: 'error'; code: BillsErrorCode; recoverable: boolean };
export interface BillMutationResult {
  snapshot: BillsSnapshot;
  replay: boolean;
}
export interface PartyBillsGateway {
  getSnapshot(id: string): Promise<BillsSnapshot>;
  mutate(input: BillMutation): Promise<BillMutationResult>;
  markNoticesRead(id: string, ids: string[]): Promise<BillsSnapshot>;
  observe(id: string, listener: (event: BillsEvent) => void): () => void;
}
export const PARTY_BILLS_GATEWAY = new InjectionToken<PartyBillsGateway>('PARTY_BILLS_GATEWAY');
