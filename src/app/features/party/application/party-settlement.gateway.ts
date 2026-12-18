import { InjectionToken } from '@angular/core';
import {
  SettlementAction,
  SettlementNotice,
  SettlementSnapshot,
} from '../domain/party-settlement.model';

export interface SettlementCommand {
  partyId: string;
  requestId: string;
  expectedRevision: string;
  action: SettlementAction;
}
export interface PartySettlementGateway {
  read(id: string): Promise<SettlementSnapshot>;
  notices(id: string): Promise<SettlementNotice[]>;
  markRead(id: string, notice: string): Promise<void>;
  command(input: SettlementCommand): Promise<void>;
  observe(id: string, refresh: () => void, connection: (connected: boolean) => void): () => void;
}
export const PARTY_SETTLEMENT_GATEWAY = new InjectionToken<PartySettlementGateway>(
  'PARTY_SETTLEMENT_GATEWAY',
);
