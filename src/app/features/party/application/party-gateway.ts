import { InjectionToken } from '@angular/core';
import { AuthPort } from '../../../core/auth/auth.port';
import { CreatePartyInput, LobbySnapshot, PartySummary } from '../domain/party.model';

export interface PartyGateway {
  listMine(accountId: string): Promise<PartySummary[]>;
  create(input: CreatePartyInput, accountId: string, displayName: string): Promise<LobbySnapshot>;
  findOpenByCode(roomCode: string): Promise<PartySummary | null>;
  join(roomCode: string, accountId: string, displayName: string): Promise<LobbySnapshot>;
  getLobby(partyId: string): Promise<LobbySnapshot>;
  observeLobby(partyId: string, listener: (snapshot: LobbySnapshot) => void): () => void;
  closeEntry(partyId: string, accountId: string): Promise<PartySummary>;
}

export const AUTH_PORT = new InjectionToken<AuthPort>('AUTH_PORT');
export const PARTY_GATEWAY = new InjectionToken<PartyGateway>('PARTY_GATEWAY');
