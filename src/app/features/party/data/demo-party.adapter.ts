import { Injectable } from '@angular/core';
import { PartyGateway } from '../application/party-gateway';
import { CreatePartyInput, LobbySnapshot, PartyError, PartySummary } from '../domain/party.model';
import { DemoPartyStore, PARTIES_KEY, StoredParty, partySummary } from './demo-party.store';
import { initialConfiguration } from '../domain/party-weights.rules';
@Injectable({ providedIn: 'root' })
export class DemoPartyAdapter implements PartyGateway {
  constructor(private readonly store: DemoPartyStore = new DemoPartyStore()) {}
  async listMine(accountId: string): Promise<PartySummary[]> {
    return this.store
      .read()
      .filter(
        (p) => p.ownerId === accountId || p.participants.some((x) => x.accountId === accountId),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(partySummary);
  }
  async create(
    input: CreatePartyInput,
    accountId: string,
    displayName: string,
  ): Promise<LobbySnapshot> {
    return this.store.write((parties) => {
      let roomCode: string;
      do {
        roomCode = String(Math.floor(100000 + Math.random() * 900000));
      } while (parties.some((p) => p.roomCode === roomCode));
      const now = new Date().toISOString();
      const p: StoredParty = {
        id: crypto.randomUUID(),
        name: input.name.trim(),
        currencyCode: input.currencyCode,
        startsAt: new Date(input.startsAt).toISOString(),
        description: input.description?.trim() || null,
        roomCode,
        ownerId: accountId,
        phase: 'LOBBY_OPEN',
        createdAt: now,
        participants: [{ accountId, displayName, joinedAt: now }],
      };
      parties.push(p);
      return this.snapshot(p);
    });
  }
  async findOpenByCode(roomCode: string): Promise<PartySummary | null> {
    const p = this.store.read().find((x) => x.roomCode === roomCode && x.phase === 'LOBBY_OPEN');
    return p ? partySummary(p) : null;
  }
  async join(roomCode: string, accountId: string, displayName: string): Promise<LobbySnapshot> {
    return this.store.write((parties) => {
      const p = parties.find((x) => x.roomCode === roomCode);
      if (!p) throw new PartyError('ROOM_NOT_FOUND', 'No encontramos esta salida.');
      if (p.phase !== 'LOBBY_OPEN')
        throw new PartyError('ROOM_CLOSED', 'El anfitrión ya cerró el ingreso.');
      if (!displayName.trim())
        throw new PartyError('PROFILE_INCOMPLETE', 'Completa tu nombre de perfil.');
      if (!p.participants.some((x) => x.accountId === accountId))
        p.participants.push({
          accountId,
          displayName: displayName.trim(),
          joinedAt: new Date().toISOString(),
        });
      return this.snapshot(p);
    });
  }
  async getLobby(partyId: string): Promise<LobbySnapshot> {
    const p = this.store.read().find((x) => x.id === partyId);
    if (!p) throw new PartyError('ROOM_NOT_FOUND', 'No encontramos esta salida.');
    return this.snapshot(p);
  }
  observeLobby(partyId: string, listener: (s: LobbySnapshot) => void): () => void {
    let stopped = false,
      last = '';
    const refresh = async () => {
      try {
        const s = await this.getLobby(partyId);
        const next = JSON.stringify(s);
        if (!stopped && next !== last) {
          last = next;
          listener(s);
        }
      } catch {
        /* Explicit recovery is available through the lobby facade. */
      }
    };
    const storage = (e: StorageEvent) => {
      if (e.key === PARTIES_KEY) void refresh();
    };
    const change = () => void refresh();
    const channel =
      typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('panitas-parties');
    channel?.addEventListener('message', change);
    window.addEventListener('storage', storage);
    window.addEventListener('panitas-parties', change);
    const timer = window.setInterval(change, 900);
    void refresh();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      channel?.close();
      window.removeEventListener('storage', storage);
      window.removeEventListener('panitas-parties', change);
    };
  }
  async closeEntry(partyId: string, accountId: string): Promise<PartySummary> {
    return this.store.write((parties) => {
      const p = parties.find((x) => x.id === partyId);
      if (!p) throw new PartyError('ROOM_NOT_FOUND', 'No encontramos esta salida.');
      if (p.ownerId !== accountId)
        throw new PartyError('FORBIDDEN', 'Solo el anfitrión puede cerrar el ingreso.');
      if (p.phase === 'FINALIZED') throw new PartyError('ROOM_CLOSED', 'Salida finalizada.');
      if (p.phase === 'LOBBY_OPEN') {
        p.phase = 'WEIGHT_CONFIGURATION';
        p.weights = initialConfiguration(p.id, p.participants);
      }
      return partySummary(p);
    });
  }
  private snapshot(p: StoredParty): LobbySnapshot {
    return {
      party: partySummary(p),
      participants: p.participants.map((x) => ({ ...x })),
      participantCount: p.participants.length,
    };
  }
}
