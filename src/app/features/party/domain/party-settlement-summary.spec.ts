import { describe, expect, it } from 'vitest';
import { settlementBills, settlementPeople } from '../testing/party-settlement.fixtures';
import { SettlementSnapshot } from './party-settlement.model';
import { projectSettlement } from './party-settlement.rules';
import { settlementSummary } from './party-settlement-summary';

describe('resumen compartible', () => {
  it('incluye importes y cobertura y no expone identificadores', () => {
    const coverages: SettlementSnapshot['coverages'] = [
      {
        id: 'private-cover',
        payerId: 'luis',
        scope: 'bill',
        target: ['second'],
        status: 'confirmed',
        approvals: ['host'],
        lines: [{ billId: 'second', beneficiaryId: 'ana', cents: '200' }],
      },
    ];
    const view: SettlementSnapshot = {
      party: {
        id: 'private-party',
        name: 'Cena',
        ownerId: 'host',
        currencyCode: 'USD',
        createdAt: '2026-12-16T20:00:00Z',
        finalizedAt: '2026-12-17T04:00:00Z',
        phase: 'FINALIZED',
      },
      revision: '6',
      billsRevision: '2',
      bills: settlementBills,
      pairs: [],
      coverages,
      ...projectSettlement('host', settlementPeople, settlementBills, {}, coverages),
    };
    const text = settlementSummary(view);
    expect(text).toContain('Cena · 2026-12-17 · Finalizada');
    expect(text).toContain('Total USD 13.01');
    expect(text).toContain('Cubierto por Luis USD 2.00');
    expect(text).toContain('Cubre a Ana USD 2.00');
    expect(text).not.toContain('private-');
    expect(settlementSummary({ ...view, party: { ...view.party, finalizedAt: null } })).toContain(
      'Provisional',
    );
  });
});
