import { Injectable, inject } from '@angular/core';
import { AUTH_PORT, PARTY_GATEWAY } from './party-gateway';
import { CreatePartyInput, LobbySnapshot, PartySummary } from '../domain/party.model';

@Injectable({ providedIn: 'root' })
export class CreatePartyUseCase {
  private readonly auth = inject(AUTH_PORT);
  private readonly parties = inject(PARTY_GATEWAY);

  execute(input: CreatePartyInput): Promise<LobbySnapshot> {
    const account = this.auth.currentAccount();
    if (!account) return Promise.reject(new Error('Inicia sesión para crear una salida.'));
    if (!account.displayName?.trim())
      return Promise.reject(new Error('Completa tu nombre de perfil antes de continuar.'));
    return this.parties.create(input, account.id, account.displayName);
  }
}

@Injectable({ providedIn: 'root' })
export class JoinPartyUseCase {
  private readonly auth = inject(AUTH_PORT);
  private readonly parties = inject(PARTY_GATEWAY);

  execute(roomCode: string): Promise<LobbySnapshot> {
    const account = this.auth.currentAccount();
    if (!account) return Promise.reject(new Error('Inicia sesión para unirte a una salida.'));
    if (!account.displayName?.trim())
      return Promise.reject(new Error('Completa tu nombre de perfil antes de unirte.'));
    return this.parties.join(roomCode, account.id, account.displayName);
  }
}

@Injectable({ providedIn: 'root' })
export class ClosePartyEntryUseCase {
  private readonly auth = inject(AUTH_PORT);
  private readonly parties = inject(PARTY_GATEWAY);
  execute(partyId: string): Promise<PartySummary> {
    const account = this.auth.currentAccount();
    if (!account) return Promise.reject(new Error('Inicia sesión para continuar.'));
    return this.parties.closeEntry(partyId, account.id);
  }
}
