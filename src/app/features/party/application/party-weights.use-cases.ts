import { Injectable, inject } from '@angular/core';
import { AUTH_PORT } from './party-gateway';
import { PARTY_WEIGHTS_GATEWAY } from './party-weights.gateway';
import { ConfirmWeightsInput, WeightsError, WeightsSnapshot } from '../domain/party-weights.model';
import { validateBlocks, validateCommand, validateSnapshot } from '../domain/party-weights.rules';
@Injectable({ providedIn: 'root' })
export class PartyWeightsUseCases {
  private readonly auth = inject(AUTH_PORT);
  private readonly gateway = inject(PARTY_WEIGHTS_GATEWAY);
  async load(id: string): Promise<WeightsSnapshot> {
    const actor = this.auth.currentAccount();
    if (!actor) throw new WeightsError('UNAUTHENTICATED');
    const snapshot = validateSnapshot(await this.gateway.getSnapshot(id));
    if (snapshot.partyId !== id) throw new WeightsError('INVALID_CONFIGURATION');
    if (!snapshot.participants.some((p) => p.accountId === actor.id))
      throw new WeightsError('FORBIDDEN');
    return snapshot;
  }
  async confirm(input: ConfirmWeightsInput): Promise<WeightsSnapshot> {
    validateCommand(input);
    const snapshot = await this.load(input.partyId);
    if (snapshot.ownerId !== this.auth.currentAccount()?.id) throw new WeightsError('FORBIDDEN');
    validateBlocks(input.blocks, snapshot.participants);
    const saved = validateSnapshot(await this.gateway.confirm(input));
    if (saved.partyId !== input.partyId || saved.configuration.lastRequestId !== input.requestId)
      throw new WeightsError('INVALID_CONFIGURATION');
    return saved;
  }
}
