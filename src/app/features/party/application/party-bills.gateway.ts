import { InjectionToken } from '@angular/core';
import { BillMutation, BillsEvent, BillsSnapshot, PartyBillsGateway } from '../domain/party-bills.model';
export interface BillsGateway extends PartyBillsGateway {}
export const PARTY_BILLS_GATEWAY_TOKEN = new InjectionToken<BillsGateway>('PARTY_BILLS_GATEWAY');
export { PARTY_BILLS_GATEWAY } from '../domain/party-bills.model';
