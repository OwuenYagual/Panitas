import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_PORT } from '../application/party-gateway';
import { PartySettlementGateway } from '../application/party-settlement.gateway';
import { SettlementAction } from '../domain/party-settlement.model';
import { settlementBills, settlementPeople } from '../testing/party-settlement.fixtures';
import { DemoPartySettlementAdapter } from './demo-party-settlement.adapter';
import { DEMO_PARTY_WRITER, PARTIES_KEY, StoredParty } from './demo-party.store';
import { observeSettlementSnapshots } from './observe-settlement-snapshots';

describe('contrato de liquidación demo', () => {
  let actor: string;
  let gateway: PartySettlementGateway;
  const id = 'test-party';
  beforeEach(() => {
    actor = 'host';
    const party: StoredParty = {
      id, ownerId: 'host', name: 'Cena', currencyCode: 'USD', phase: 'WEIGHT_CONFIGURATION', roomCode: '832763',
      startsAt: '2026-12-17', createdAt: '2026-12-17', description: null,
      participants: settlementPeople.map(p => ({ ...p, joinedAt: '2026-12-17' })),
      billsRevision: 2,
      bills: settlementBills.map(b => ({
        ...b, partyId: id, category: 'other', baseCents: Number(b.totalCents), charge: { kind: 'none' },
        totalCents: Number(b.totalCents), chargeCents: 0, weightRevision: 1, revision: 1,
        createdAt: '2026-12-17', updatedAt: '2026-12-17', deletedAt: null,
        allocations: Object.entries(b.allocations).map(([accountId, cents]) => ({
          accountId, amountCents: Number(cents), weightRevision: 1, billId: b.id,
        })),
      })),
    };
    localStorage.setItem(PARTIES_KEY, JSON.stringify([party]));
    TestBed.configureTestingModule({ providers: [
      { provide: AUTH_PORT, useValue: { currentAccount: () => ({ id: actor }) } },
      { provide: DEMO_PARTY_WRITER, useValue: async (work: () => unknown) => work() },
    ] });
    gateway = TestBed.inject(DemoPartySettlementAdapter);
  });
  async function act(action: SettlementAction) {
    await gateway.command({ partyId: id, requestId: crypto.randomUUID(),
      expectedRevision: (await gateway.read(id)).revision, action });
  }
  it('mantiene saldo hasta que el anfitrión confirma y permite corregirlo', async () => {
    actor = 'ana';
    await act({ kind: 'payment', accountId: 'ana', action: 'report' });
    expect((await gateway.read(id)).receivableCents).toBe('867');
    await expect(act({ kind: 'payment', accountId: 'ana', action: 'confirm' })).rejects.toThrow('FORBIDDEN');
    actor = 'host';
    await act({ kind: 'payment', accountId: 'ana', action: 'confirm' });
    expect((await gateway.read(id)).receivableCents).toBe('445');
    await act({ kind: 'payment', accountId: 'ana', action: 'reset' });
    expect((await gateway.read(id)).receivableCents).toBe('867');
  });
  it('exige doble confirmación y conserva el cierre al cambiar de actor', async () => {
    actor = 'luis';
    await act({ kind: 'offer', scope: 'person', target: ['ana'] });
    const view = await gateway.read(id);
    const coverageId = view.coverages[0].id;
    await expect(act({ kind: 'decision', coverageId, action: 'accept', asHost: false })).rejects.toThrow('FORBIDDEN');
    expect(view.participants.find(p => p.accountId === 'ana')?.assignedCents).toBe('422');
    actor = 'ana';
    await act({ kind: 'decision', coverageId, action: 'accept', asHost: false });
    expect((await gateway.read(id)).participants.find(p => p.accountId === 'ana')?.assignedCents).toBe('0');
    expect((await gateway.notices(id)).every(n => n.recipientId === 'ana')).toBe(true);
    actor = 'host';
    await act({ kind: 'finalize' });
    const closed = await gateway.read(id);
    actor = 'ana';
    await expect(act({ kind: 'offer', scope: 'bill', target: ['second'] })).rejects.toThrow('PARTY_FINALIZED');
    expect(await gateway.read(id)).toEqual(closed);
    actor = 'other';
    await expect(gateway.read(id)).rejects.toThrow('FORBIDDEN');
  });
});

it('relee cuando recibe eventos durante una lectura en curso', async () => {
  let resolve!: (value: number) => void;
  const read = vi.fn().mockImplementationOnce(() => new Promise<number>(r => { resolve = r; })).mockResolvedValueOnce(2);
  const adopt = vi.fn();
  const reader = observeSettlementSnapshots(read, adopt, vi.fn());
  const pending = reader.refresh();
  await reader.refresh();
  resolve(1);
  await pending;
  expect(adopt.mock.calls).toEqual([[1], [2]]);
});
