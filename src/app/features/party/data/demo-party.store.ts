import { Inject, Injectable, InjectionToken, Optional } from '@angular/core';
import type { BillNotice, PartyBill } from '../domain/party-bills.model';
import { LobbyParticipant, PartySummary } from '../domain/party.model';
import { WeightConfiguration, WeightsError } from '../domain/party-weights.model';
import type { DemoSettlement } from './demo-party-settlement.adapter';
export const PARTIES_KEY = 'panitas.demo.parties.v1';
export interface StoredParty extends PartySummary {
  participants: LobbyParticipant[];
  settlement?: DemoSettlement;
  weights?: WeightConfiguration;
  lastPayloadHash?: string;
  bills?: PartyBill[];
  billsRevision?: number;
  billNotices?: BillNotice[];
  billRequests?: { requestId: string; payload: string }[];
}
export type ExclusiveWriter = <T>(work: () => T | Promise<T>) => Promise<T>;
export const DEMO_PARTY_WRITER = new InjectionToken<ExclusiveWriter>('DEMO_PARTY_WRITER');
const nativeWriter: ExclusiveWriter = async (work) => {
  if (typeof navigator === 'undefined' || !navigator.locks)
    throw new WeightsError('STORAGE_UNAVAILABLE');
  return navigator.locks.request('panitas.demo.parties.write', { mode: 'exclusive' }, work);
};
@Injectable({ providedIn: 'root' })
export class DemoPartyStore {
  private readonly exclusive: ExclusiveWriter;
  constructor(@Optional() @Inject(DEMO_PARTY_WRITER) writer: ExclusiveWriter | null = null) {
    this.exclusive = writer ?? nativeWriter;
  }
  read(): StoredParty[] {
    try {
      const data: unknown = JSON.parse(localStorage.getItem(PARTIES_KEY) ?? '[]');
      if (
        !Array.isArray(data) ||
        data.some(
          (p) =>
            !p ||
            typeof p !== 'object' ||
            typeof p.id !== 'string' ||
            typeof p.ownerId !== 'string' ||
            typeof p.name !== 'string' ||
            !['LOBBY_OPEN', 'WEIGHT_CONFIGURATION', 'FINALIZED'].includes(p.phase) ||
            !Array.isArray(p.participants) ||
            p.participants.some(
              (person: LobbyParticipant) =>
                !person ||
                typeof person.accountId !== 'string' ||
                typeof person.displayName !== 'string' ||
                typeof person.joinedAt !== 'string',
            ),
        )
      )
        throw new Error('corrupt');
      return data as StoredParty[];
    } catch {
      throw new WeightsError('STORAGE_UNAVAILABLE');
    }
  }
  write<T>(change: (parties: StoredParty[]) => T): Promise<T> {
    return this.exclusive(() => {
      const parties = this.read();
      const result = change(parties);
      try {
        localStorage.setItem(PARTIES_KEY, JSON.stringify(parties));
      } catch {
        throw new WeightsError('STORAGE_UNAVAILABLE');
      }
      window.dispatchEvent(new Event('panitas-parties'));
      if (typeof BroadcastChannel !== 'undefined') {
        const c = new BroadcastChannel('panitas-parties');
        c.postMessage({ changed: true });
        c.close();
      }
      return result;
    });
  }
}
export function partySummary(p: StoredParty): PartySummary {
  return {
    id: p.id,
    name: p.name,
    currencyCode: p.currencyCode,
    startsAt: p.startsAt,
    description: p.description,
    roomCode: p.roomCode,
    ownerId: p.ownerId,
    phase: p.phase,
    createdAt: p.createdAt,
    ...(p.finalizedAt ? { finalizedAt: p.finalizedAt, finalTotalCents: p.finalTotalCents } : {}),
  };
}
