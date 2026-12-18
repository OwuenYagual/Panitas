import { LobbyParticipant } from './party.model';

export interface WeightParticipant extends LobbyParticipant {
  avatarUrl?: string;
}
export interface SingleWeightBlock {
  kind: 'single';
  accountId: string;
  weight: number;
}
export interface PairMember {
  accountId: string;
  previousWeight: number;
  internalWeight?: number;
}
export interface PairWeightBlock {
  kind: 'pair';
  members: [PairMember, PairMember];
  weight: number;
}
export type WeightBlock = SingleWeightBlock | PairWeightBlock;
export interface WeightConfiguration {
  partyId: string;
  revision: number;
  blocks: WeightBlock[];
  confirmedAt: string | null;
  confirmedBy: string | null;
  lastRequestId: string | null;
  lastExpectedRevision: number | null;
}
export interface WeightsSnapshot {
  partyId: string;
  ownerId: string;
  phase: 'WEIGHT_CONFIGURATION';
  participants: WeightParticipant[];
  configuration: WeightConfiguration;
}
export interface ConfirmWeightsInput {
  partyId: string;
  expectedRevision: number;
  requestId: string;
  blocks: readonly WeightBlock[];
}
export type WeightsErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'ROOM_NOT_FOUND'
  | 'WRONG_PHASE'
  | 'INVALID_CONFIGURATION'
  | 'INVALID_REQUEST'
  | 'VERSION_CONFLICT'
  | 'STORAGE_UNAVAILABLE';
export const WEIGHTS_ERRORS: Record<WeightsErrorCode, string> = {
  UNAUTHENTICATED: 'Inicia sesión para continuar.',
  FORBIDDEN: 'No tienes permiso para esta acción.',
  ROOM_NOT_FOUND: 'No encontramos esta salida.',
  WRONG_PHASE: 'El ingreso todavía está abierto.',
  INVALID_CONFIGURATION: 'Revisa el reparto o vuelve a cargarlo.',
  INVALID_REQUEST: 'No se pudo validar la confirmación.',
  VERSION_CONFLICT: 'El reparto cambió en otra sesión.',
  STORAGE_UNAVAILABLE: 'No se pudo guardar. Reintenta.',
};
export class WeightsError extends Error {
  constructor(readonly code: WeightsErrorCode) {
    super(WEIGHTS_ERRORS[code]);
    this.name = 'WeightsError';
  }
}
export interface ExactShare {
  accountId: string;
  numerator: bigint;
  denominator: bigint;
}
export type WeightsEvent =
  | { kind: 'snapshot'; snapshot: WeightsSnapshot }
  | { kind: 'connection'; state: 'connected' | 'reconnecting' | 'offline' }
  | { kind: 'error'; code: WeightsErrorCode; recoverable: boolean };
