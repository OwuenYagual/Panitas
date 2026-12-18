import { Injectable, inject } from '@angular/core';
import { AUTH_PORT } from '../application/party-gateway';
import {
  BillImpactRequired,
  BillMutation,
  BillNotice,
  BillsError,
  BillsEvent,
  BillsSnapshot,
  PartyBillsGateway,
} from '../domain/party-bills.model';
import { balancesFor, makeBill } from '../domain/party-bills.rules';
import { demoCoverageNotice, demoSettlementView, expireDemoOffers } from './demo-party-settlement.adapter';
import { DemoPartyStore, StoredParty } from './demo-party.store';

@Injectable({ providedIn: 'root' })
export class DemoPartyBillsAdapter implements PartyBillsGateway {
  private readonly auth = inject(AUTH_PORT);
  private readonly store = inject(DemoPartyStore);

  async getSnapshot(id: string): Promise<BillsSnapshot> {
    const party = this.find(id);
    const actor = this.auth.currentAccount()?.id;
    if (!actor || !party.participants.some((person) => person.accountId === actor)) {
      throw new BillsError('FORBIDDEN');
    }
    const bills = (party.bills ?? [])
      .filter((bill) => !bill.deletedAt)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const notices = (party.billNotices ?? []).filter((notice) => notice.recipientId === actor);
    return {
      partyId: id,
      ownerId: party.ownerId,
      currencyCode: party.currencyCode,
      weightsRevision: party.weights?.revision ?? 0,
      billsRevision: party.billsRevision ?? 0,
      participants: party.participants,
      bills,
      balances: balancesFor(bills, party.participants),
      notices,
      unreadCount: notices.filter((notice) => !notice.readAt).length,
    };
  }

  async mutate(input: BillMutation) {
    const actor = this.auth.currentAccount()?.id;
    if (!actor) throw new BillsError('UNAUTHENTICATED');
    const replay = await this.store.write((parties) => {
      const party = parties.find((item) => item.id === input.partyId);
      if (!party) throw new BillsError('ROOM_NOT_FOUND');
      if (party.ownerId !== actor) throw new BillsError('FORBIDDEN');
      if (party.phase === 'FINALIZED') throw new BillsError('PARTY_FINALIZED');
      const weights = party.weights;
      if (!weights?.confirmedAt || weights.revision < 1)
        throw new BillsError('WEIGHTS_UNCONFIRMED');

      const revision = party.billsRevision ?? 0;
      const { impactToken, ...payloadInput } = input;
      const payload = JSON.stringify(payloadInput);
      const requests = (party.billRequests ??= []);
      const prior = requests.find((request) => request.requestId === input.requestId);
      if (prior) {
        if (prior.payload !== payload) throw new BillsError('INVALID_REQUEST');
        return true;
      }
      if (revision !== input.expectedBillsRevision) throw new BillsError('VERSION_CONFLICT');

      const before = demoSettlementView(party);
      const bills = (party.bills ??= []);
      const previous =
        input.kind === 'create'
          ? undefined
          : bills.find((bill) => bill.id === input.billId && !bill.deletedAt);
      if (input.kind !== 'create' && !previous) throw new BillsError('BILL_NOT_FOUND');
      let bill;
      if (input.kind === 'delete') {
        bill = { ...previous!, deletedAt: new Date().toISOString() };
      } else {
        const draft = { ...input.draft };
        if (draft.includedParticipantIds === undefined && previous) {
          draft.includedParticipantIds = previous.includedParticipantIds;
        }
        bill = makeBill(
          draft,
          previous?.id ?? crypto.randomUUID(),
          party.id,
          weights.blocks,
          party.participants,
          weights.revision,
        );
      }
      if (previous) {
        bill.revision = previous.revision + 1;
        bill.createdAt = previous.createdAt;
        bills[bills.indexOf(previous)] = bill;
      } else {
        bills.push(bill);
      }
      party.billsRevision = revision + 1;
      const state = party.settlement;
      if (state) {
        const invalidatedCoverages: string[] = [];
        const affectedTransfers: { payerId: string; beneficiaryId: string; cents: string }[] = [];
        const resetPayments: { accountId: string; before: string; after: string }[] = [];
        const pending = state.coverages.filter(c => c.status === 'pending');
        for (const coverage of state.coverages.filter(c => c.status === 'confirmed')) {
          let affected = false;
          for (const line of coverage.lines) {
            if (line.invalidated || line.billId !== bill.id) continue;
            const share = bill.deletedAt ? undefined : bill.allocations.find(a => a.accountId === line.beneficiaryId)?.amountCents;
            if (String(share) !== line.cents) {
              line.invalidated = true;
              affectedTransfers.push({ payerId: coverage.payerId, beneficiaryId: line.beneficiaryId, cents: line.cents });
              affected = true;
            }
          }
          if (affected) {
            invalidatedCoverages.push(coverage.id);
            demoCoverageNotice(party, state, coverage, actor, 'adjusted');
          }
        }
        for (const row of demoSettlementView(party).participants) {
          const old = before.participants.find(p => p.accountId === row.accountId);
          if (row.accountId === actor || !old || old.assignedCents === row.assignedCents) continue;
          if (old.paymentStatus !== 'pending') {
            resetPayments.push({ accountId: row.accountId, before: old.assignedCents, after: row.assignedCents });
          }
          state.payments[row.accountId] = 'pending';
          state.history.push({ accountId: row.accountId, status: 'pending', amountCents: row.assignedCents,
            actorId: actor, reason: 'bill_changed' });
        }
        expireDemoOffers(party, state, actor);
        const expiredOffers = pending.filter(c => c.status === 'expired').map(c => c.id);
        const token = JSON.stringify([before.revision, payload]);
        if ((invalidatedCoverages.length || resetPayments.length || expiredOffers.length) && impactToken !== token)
          throw new BillImpactRequired({ impactToken: token, invalidatedCoverages, affectedTransfers, resetPayments, expiredOffers });
      }
      const balances = new Map(
        balancesFor(bills, party.participants).map((row) => [row.accountId, row.amountCents]),
      );
      const notices = (party.billNotices ??= []);
      const changeKind: BillNotice['changeKind'] =
        input.kind === 'create' ? 'created' : input.kind === 'update' ? 'updated' : 'deleted';
      for (const { accountId } of party.participants) {
        const wasIncluded =
          previous && (previous.includedParticipantIds?.includes(accountId) ?? true);
        const isIncluded =
          !bill.deletedAt && (bill.includedParticipantIds?.includes(accountId) ?? true);
        if (!wasIncluded && !isIncluded) continue;
        notices.push({
          id: crypto.randomUUID(),
          partyId: party.id,
          recipientId: accountId,
          billId: bill.id,
          billsRevision: party.billsRevision,
          changeKind,
          billTitle: bill.title,
          newShareCents: isIncluded
            ? (bill.allocations.find((row) => row.accountId === accountId)?.amountCents ?? 0)
            : 0,
          previousShareCents: wasIncluded
            ? (previous.allocations.find((row) => row.accountId === accountId)?.amountCents ?? 0)
            : null,
          newBalanceCents: balances.get(accountId) ?? 0,
          createdAt: new Date().toISOString(),
          readAt: null,
        });
      }
      requests.push({ requestId: input.requestId, payload });
      return false;
    });
    return { snapshot: await this.getSnapshot(input.partyId), replay };
  }

  async markNoticesRead(id: string, ids: string[]) {
    const actor = this.auth.currentAccount()?.id;
    await this.store.write((parties) => {
      const party = parties.find((item) => item.id === id);
      if (!party) throw new BillsError('ROOM_NOT_FOUND');
      for (const notice of party.billNotices ?? []) {
        if (notice.recipientId === actor && ids.includes(notice.id)) {
          notice.readAt ??= new Date().toISOString();
        }
      }
    });
    return this.getSnapshot(id);
  }

  observe(id: string, listener: (event: BillsEvent) => void) {
    let stopped = false;
    const refresh = async () => {
      try {
        const snapshot = await this.getSnapshot(id);
        if (!stopped) listener({ kind: 'snapshot', snapshot });
      } catch {
        // Try the next refresh when a snapshot is temporarily unavailable.
      }
    };
    window.addEventListener('panitas-parties', refresh);
    const timer = window.setInterval(refresh, 1000);
    void refresh();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('panitas-parties', refresh);
    };
  }

  private find(id: string): StoredParty {
    const party = this.store.read().find((item) => item.id === id);
    if (!party) throw new BillsError('ROOM_NOT_FOUND');
    return party;
  }
}
