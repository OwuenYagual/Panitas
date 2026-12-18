import { InjectionToken } from '@angular/core';
import { ConfirmWeightsInput, WeightsEvent, WeightsSnapshot } from '../domain/party-weights.model';
export interface PartyWeightsGateway {
  getSnapshot(partyId: string): Promise<WeightsSnapshot>;
  confirm(input: ConfirmWeightsInput): Promise<WeightsSnapshot>;
  observe(partyId: string, listener: (event: WeightsEvent) => void): () => void;
}
export const PARTY_WEIGHTS_GATEWAY = new InjectionToken<PartyWeightsGateway>(
  'PARTY_WEIGHTS_GATEWAY',
);
