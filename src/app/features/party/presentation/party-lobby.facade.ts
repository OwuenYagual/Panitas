import { Inject, Injectable, signal } from '@angular/core';
import { PARTY_GATEWAY, PartyGateway } from '../application/party-gateway';
import { LobbySnapshot } from '../domain/party.model';

@Injectable({ providedIn: 'root' })
export class PartyLobbyFacade {
  readonly snapshot = signal<LobbySnapshot | null>(null);
  readonly connectionState = signal<'connected' | 'reconnecting'>('connected');
  private stop: (() => void) | null = null;

  constructor(@Inject(PARTY_GATEWAY) private readonly gateway: PartyGateway) {}

  async open(partyId: string): Promise<LobbySnapshot> {
    const snapshot = await this.gateway.getLobby(partyId);
    this.start(snapshot);
    return snapshot;
  }

  start(snapshot: LobbySnapshot): void {
    this.stop?.();
    this.snapshot.set(snapshot);
    this.connectionState.set('connected');
    this.stop = this.gateway.observeLobby(snapshot.party.id, (next) => {
      this.snapshot.set(next);
      this.connectionState.set('connected');
    });
  }

  async refresh(): Promise<void> {
    const id = this.snapshot()?.party.id;
    if (!id) return;
    this.connectionState.set('reconnecting');
    try {
      this.snapshot.set(await this.gateway.getLobby(id));
      this.connectionState.set('connected');
    } catch {
      this.connectionState.set('reconnecting');
    }
  }

  dispose(): void {
    this.stop?.();
    this.stop = null;
  }
}
