import { AccountProfile } from '../../../core/auth/account-profile.model';
export type PartyPhase = 'LOBBY_OPEN' | 'WEIGHT_CONFIGURATION' | 'FINALIZED';

export interface PartySummary {
  id: string;
  name: string;
  currencyCode: string;
  startsAt: string;
  description: string | null;
  roomCode: string;
  ownerId: string;
  phase: PartyPhase;
  createdAt: string;
  finalizedAt?: string | null;
  finalTotalCents?: string | null;
}
export interface LobbyParticipant {
  accountId: string;
  displayName: string;
  joinedAt: string;
}
export interface LobbySnapshot {
  party: PartySummary;
  participants: LobbyParticipant[];
  participantCount: number;
}
export interface CreatePartyInput {
  name: string;
  currencyCode: string;
  startsAt: string;
  description?: string;
}
export type { AccountProfile };
export type PartyErrorCode =
  | 'ROOM_NOT_FOUND'
  | 'ROOM_CLOSED'
  | 'PROFILE_INCOMPLETE'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'EMAIL_IN_USE'
  | 'INVALID_CREDENTIALS'
  | 'STORAGE_UNAVAILABLE';
export class PartyError extends Error {
  constructor(
    readonly code: PartyErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PartyError';
  }
}
