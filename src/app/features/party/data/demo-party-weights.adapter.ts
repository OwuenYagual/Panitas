import { Inject, Injectable } from '@angular/core';
import { AuthPort } from '../../../core/auth/auth.port';
import { AUTH_PORT } from '../application/party-gateway';
import { PartyWeightsGateway } from '../application/party-weights.gateway';
import {
  ConfirmWeightsInput,
  WeightsError,
  WeightsEvent,
  WeightsSnapshot,
} from '../domain/party-weights.model';
import {
  canonicalBlocks,
  cloneBlocks,
  initialConfiguration,
  validateBlocks,
  validateCommand,
  validateSnapshot,
} from '../domain/party-weights.rules';
import { DemoPartyStore, PARTIES_KEY, StoredParty } from './demo-party.store';
import { observeWeightSnapshots } from './observe-weight-snapshots';
@Injectable({ providedIn: 'root' })
export class DemoPartyWeightsAdapter implements PartyWeightsGateway {
  constructor(
    @Inject(AUTH_PORT) private readonly auth: AuthPort,
    private readonly store: DemoPartyStore,
  ) {}
  private find(parties: StoredParty[], id: string): StoredParty {
    const actor = this.auth.currentAccount();
    if (!actor) throw new WeightsError('UNAUTHENTICATED');
    const p = parties.find((p) => p.id === id);
    if (!p) throw new WeightsError('ROOM_NOT_FOUND');
    if (!p.participants.some((x) => x.accountId === actor.id)) throw new WeightsError('FORBIDDEN');
    if (p.phase !== 'WEIGHT_CONFIGURATION') throw new WeightsError('WRONG_PHASE');
    return p;
  }
  private snapshot(p: StoredParty): WeightsSnapshot {
    return validateSnapshot({
      partyId: p.id,
      ownerId: p.ownerId,
      phase: p.phase,
      participants: p.participants,
      configuration: p.weights,
    });
  }
  async getSnapshot(id: string): Promise<WeightsSnapshot> {
    const p = this.find(this.store.read(), id);
    if (p.weights !== undefined) return this.snapshot(p);
    return this.store.write((rows) => {
      const current = this.find(rows, id);
      if (current.weights === undefined)
        current.weights = initialConfiguration(id, current.participants);
      return this.snapshot(current);
    });
  }
  async confirm(input: ConfirmWeightsInput): Promise<WeightsSnapshot> {
    validateCommand(input);
    const base = await this.getSnapshot(input.partyId);
    validateBlocks(input.blocks, base.participants);
    const blocks = cloneBlocks(input.blocks);
    const canonical = canonicalBlocks(blocks);
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
    const fingerprint = Array.from(new Uint8Array(hash), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('');
    return this.store.write((rows) => {
      const p = this.find(rows, input.partyId);
      if (p.ownerId !== this.auth.currentAccount()?.id) throw new WeightsError('FORBIDDEN');
      const c = this.snapshot(p).configuration;
      if (c.lastRequestId === input.requestId) {
        if (
          c.lastExpectedRevision !== input.expectedRevision ||
          p.lastPayloadHash !== fingerprint ||
          canonicalBlocks(c.blocks) !== canonical
        )
          throw new WeightsError('INVALID_REQUEST');
        return this.snapshot(p);
      }
      if (c.revision !== input.expectedRevision) throw new WeightsError('VERSION_CONFLICT');
      if (c.revision >= Number.MAX_SAFE_INTEGER) throw new WeightsError('INVALID_REQUEST');
      validateBlocks(blocks, p.participants);
      p.weights = {
        partyId: p.id,
        revision: c.revision + 1,
        blocks,
        confirmedAt: new Date().toISOString(),
        confirmedBy: p.ownerId,
        lastRequestId: input.requestId,
        lastExpectedRevision: input.expectedRevision,
      };
      p.lastPayloadHash = fingerprint;
      return this.snapshot(p);
    });
  }
  observe(id: string, listener: (e: WeightsEvent) => void): () => void {
    return observeWeightSnapshots(
      () => this.getSnapshot(id),
      listener,
      (refresh) => {
        const c =
          typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('panitas-parties');
        const storage = (e: StorageEvent) => {
          if (e.key === PARTIES_KEY) refresh();
        };
        c?.addEventListener('message', refresh);
        window.addEventListener('storage', storage);
        window.addEventListener('panitas-parties', refresh);
        return () => {
          c?.close();
          window.removeEventListener('storage', storage);
          window.removeEventListener('panitas-parties', refresh);
        };
      },
    );
  }
}
