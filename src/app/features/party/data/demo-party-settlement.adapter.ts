import { Injectable, inject } from '@angular/core';
import { AUTH_PORT } from '../application/party-gateway';
import { PartySettlementGateway, SettlementCommand } from '../application/party-settlement.gateway';
import {
  Coverage,
  PaymentStatus,
  SettlementNotice,
  SettlementSnapshot,
} from '../domain/party-settlement.model';
import { nextPaymentStatus } from '../domain/party-payment.rules';
import {
  coverageConflict,
  coverageLines,
  projectSettlement,
} from '../domain/party-settlement.rules';
import { DemoPartyStore, StoredParty } from './demo-party.store';

export interface DemoSettlement {
  revision: number;
  payments: Record<string, PaymentStatus>;
  history: {
    accountId: string;
    status: PaymentStatus;
    amountCents: string;
    actorId: string;
    reason: string;
  }[];
  coverages: Coverage[];
  notices: SettlementNotice[];
  requests: Record<string, string>;
  final?: SettlementSnapshot;
}

export function demoSettlementView(party: StoredParty): SettlementSnapshot {
  if (party.settlement?.final) return party.settlement.final;
  const state = party.settlement;
  const bills = (party.bills ?? [])
    .filter((b) => !b.deletedAt)
    .map((b) => ({
      id: b.id,
      title: b.title,
      totalCents: String(b.totalCents),
      allocations: Object.fromEntries(
        b.allocations.map((a) => [a.accountId, String(a.amountCents)]),
      ),
    }));
  const coverages = state?.coverages ?? [];
  return {
    party: {
      id: party.id,
      name: party.name,
      ownerId: party.ownerId,
      currencyCode: party.currencyCode,
      createdAt: party.createdAt,
      phase: party.phase,
      finalizedAt: party.finalizedAt,
    },
    revision: String(
      (state?.revision ?? 0) +
        (party.billsRevision ?? 0) +
        (party.weights?.revision ?? 0) +
        party.participants.length +
        (party.phase === 'LOBBY_OPEN' ? 0 : 1),
    ),
    billsRevision: String(party.billsRevision ?? 0),
    bills,
    coverages,
    paymentHistory: state?.history ?? [],
    pairs: (party.weights?.confirmedAt ? party.weights.blocks : []).flatMap((b) =>
      b.kind === 'pair' ? [b.members.map((m) => m.accountId)] : [],
    ),
    ...projectSettlement(
      party.ownerId,
      party.participants,
      bills,
      state?.payments ?? {},
      coverages,
    ),
  };
}

export function demoCoverageNotice(
  party: StoredParty,
  state: DemoSettlement,
  coverage: Coverage,
  actorId: string,
  kind: SettlementNotice['kind'],
): void {
  for (const recipientId of new Set([
    party.ownerId,
    coverage.payerId,
    ...coverage.lines.map((l) => l.beneficiaryId),
  ])) {
    state.notices.unshift({
      id: crypto.randomUUID(),
      recipientId,
      actorId,
      kind,
      coverageId: coverage.id,
      scope: coverage.scope,
      cents: String(coverage.lines.reduce((sum, line) => sum + BigInt(line.cents), 0n)),
      readAt: null,
    });
  }
}

export function expireDemoOffers(
  party: StoredParty,
  state: DemoSettlement,
  actor: string,
  all = false,
): void {
  const view = demoSettlementView(party);
  for (const coverage of state.coverages.filter((c) => c.status === 'pending')) {
    let lines: Coverage['lines'] = [];
    if (!all) {
      try {
        lines = coverageLines(view, coverage.payerId, coverage.scope, coverage.target);
      } catch (error) {
        if (!(error instanceof Error) || error.message !== 'INVALID_SCOPE') throw error;
      }
    }
    const same = JSON.stringify(lines) === JSON.stringify(coverage.lines);
    if (all || !same || coverageConflict(view, coverage.payerId, lines)) {
      coverage.status = 'expired';
      demoCoverageNotice(party, state, coverage, actor, 'expired');
    }
  }
}

@Injectable({ providedIn: 'root' })
export class DemoPartySettlementAdapter implements PartySettlementGateway {
  private readonly store = inject(DemoPartyStore);
  private readonly auth = inject(AUTH_PORT);

  async read(id: string) {
    return demoSettlementView(this.party(this.store.read(), id));
  }
  async notices(id: string) {
    const party = this.party(this.store.read(), id);
    return (party.settlement?.notices ?? []).filter((n) => n.recipientId === this.actor());
  }
  async markRead(id: string, notice: string) {
    await this.store.write((parties) => {
      const row = this.party(parties, id).settlement?.notices.find(
        (n) => n.id === notice && n.recipientId === this.actor(),
      );
      if (row) row.readAt ??= new Date().toISOString();
    });
  }
  observe(_id: string, refresh: () => void, connection: (value: boolean) => void) {
    window.addEventListener('panitas-parties', refresh);
    window.addEventListener('storage', refresh);
    connection(true);
    refresh();
    return () => {
      window.removeEventListener('panitas-parties', refresh);
      window.removeEventListener('storage', refresh);
    };
  }

  async command(input: SettlementCommand) {
    await this.store.write((parties) => {
      const party = this.party(parties, input.partyId);
      const actor = this.actor();
      const { action } = input;
      const state = (party.settlement ??= {
        revision: 0,
        payments: {},
        history: [],
        coverages: [],
        notices: [],
        requests: {},
      });
      const payload = JSON.stringify([actor, input.expectedRevision, action]);
      if (Object.hasOwn(state.requests, input.requestId)) {
        if (state.requests[input.requestId] !== payload) throw new Error('REQUEST_CONFLICT');
        return;
      }
      if (action.kind === 'finalize' && actor !== party.ownerId) throw new Error('FORBIDDEN');
      if (party.phase === 'FINALIZED') {
        if (action.kind === 'finalize') return;
        throw new Error('PARTY_FINALIZED');
      }
      const view = demoSettlementView(party);
      if (view.revision !== input.expectedRevision) throw new Error('VERSION_CONFLICT');
      state.revision++;
      if (action.kind === 'payment') {
        const row = view.participants.find((p) => p.accountId === action.accountId);
        const permitted =
          action.action === 'report' ? actor === action.accountId : actor === party.ownerId;
        if (!permitted) throw new Error('FORBIDDEN');
        const next = row ? nextPaymentStatus(row.paymentStatus, action.action) : null;
        if (!next || !row || row.accountId === party.ownerId || row.assignedCents === '0')
          throw new Error('INVALID_TRANSITION');
        state.payments[row.accountId] = next;
        state.history.push({
          accountId: row.accountId,
          status: next,
          amountCents: row.assignedCents,
          actorId: actor,
          reason: action.action,
        });
        expireDemoOffers(party, state, actor);
      } else if (action.kind === 'offer') {
        const lines = coverageLines(view, actor, action.scope, action.target);
        const conflict = coverageConflict(view, actor, lines);
        if (conflict) throw new Error(conflict);
        const coverage: Coverage = {
          id: crypto.randomUUID(),
          payerId: actor,
          scope: action.scope,
          target: action.target,
          lines,
          approvals: [],
          status: 'pending',
        };
        state.coverages.push(coverage);
        demoCoverageNotice(party, state, coverage, actor, 'received');
      } else if (action.kind === 'decision') {
        const c = state.coverages.find((item) => item.id === action.coverageId);
        if (!c || c.status !== 'pending')
          throw new Error(c?.status === 'expired' ? 'COVERAGE_EXPIRED' : 'INVALID_TRANSITION');
        const host = action.asHost && actor === party.ownerId && actor !== c.payerId;
        const beneficiary = c.lines.some((l) => l.beneficiaryId === actor);
        if (
          action.action === 'cancel'
            ? actor !== c.payerId
            : actor === c.payerId || (!host && !beneficiary)
        )
          throw new Error('FORBIDDEN');
        if (action.action === 'accept') {
          expireDemoOffers(party, state, actor);
          if (c.status === 'pending') {
            if (c.approvals.includes(actor) && !host) throw new Error('INVALID_TRANSITION');
            if (!c.approvals.includes(actor)) c.approvals.push(actor);
            demoCoverageNotice(party, state, c, actor, 'accepted');
            if (host || c.lines.every((l) => c.approvals.includes(l.beneficiaryId))) {
              c.status = 'confirmed';
              demoCoverageNotice(party, state, c, actor, 'confirmed');
              expireDemoOffers(party, state, actor);
            }
          }
        } else {
          c.status = action.action === 'reject' ? 'rejected' : 'cancelled';
          demoCoverageNotice(party, state, c, actor, c.status);
        }
      } else {
        expireDemoOffers(party, state, actor, true);
        party.phase = 'FINALIZED';
        party.finalizedAt = new Date().toISOString();
        party.finalTotalCents = view.totalCents;
        state.final = demoSettlementView(party);
      }
      state.requests[input.requestId] = payload;
    });
  }

  private party(parties: StoredParty[], id: string) {
    const actor = this.actor();
    const party = parties.find(
      (p) => p.id === id && p.participants.some((m) => m.accountId === actor),
    );
    if (!party) throw new Error('FORBIDDEN');
    return party;
  }
  private actor() {
    const id = this.auth.currentAccount()?.id;
    if (!id) throw new Error('UNAUTHENTICATED');
    return id;
  }
}
