import { describe, expect, it } from 'vitest';
import type { SettlementSnapshot } from './party-settlement.model';
import { coverageConflict, coverageLines, projectSettlement } from './party-settlement.rules';
import { settlementBills, settlementPeople } from '../testing/party-settlement.fixtures';

const snapshot: SettlementSnapshot = {
  party: {
    id: 'party',
    name: 'Cena',
    ownerId: 'host',
    currencyCode: 'USD',
    createdAt: '2026-12-17',
    phase: 'WEIGHT_CONFIGURATION',
  },
  revision: '4',
  billsRevision: '2',
  pairs: [['ana', 'luis']],
  bills: settlementBills,
  coverages: [],
  ...projectSettlement('host', settlementPeople, settlementBills, {}, []),
};

describe('alcance de cobertura', () => {
  it('expande los cuatro alcances con las cuotas originales y omite la del oferente', () => {
    const person = coverageLines(snapshot, 'luis', 'person', ['ana']);
    const pair = coverageLines(snapshot, 'host', 'pair', ['luis', 'ana']);
    const bill = coverageLines(snapshot, 'luis', 'bill', ['second']);
    const party = coverageLines(snapshot, 'luis', 'party', []);
    expect(person.map((l) => l.cents)).toEqual(['222', '200']);
    expect(pair.map((l) => l.cents)).toEqual(['222', '445', '200']);
    expect(bill.map((l) => l.cents)).toEqual(['200', '100']);
    expect(party.map((l) => l.cents)).toEqual(['222', '334', '200', '100']);
    expect(() => coverageLines(snapshot, 'host', 'pair', ['ana', 'ana'])).toThrow('INVALID_SCOPE');
  });

  it('bloquea cuotas ya transferidas o pagos declarados de cualquiera de los lados', () => {
    const lines = coverageLines(snapshot, 'luis', 'person', ['ana']);
    const existing: SettlementSnapshot = {
      ...snapshot,
      coverages: [
        {
          id: '1',
          payerId: 'host',
          scope: 'person',
          target: ['ana'],
          lines,
          status: 'confirmed',
          approvals: ['ana'],
        },
      ],
    };
    expect(coverageConflict(existing, 'luis', lines)).toBe('COVERAGE_CONFLICT');
    for (const accountId of ['ana', 'luis']) {
      const locked = {
        ...snapshot,
        participants: snapshot.participants.map((p) =>
          p.accountId === accountId ? { ...p, paymentStatus: 'reported' as const } : p,
        ),
      };
      expect(coverageConflict(locked, 'luis', lines)).toBe('PAYMENT_LOCKED');
    }
    expect(coverageConflict(snapshot, 'luis', [])).toBe('INVALID_SCOPE');
  });
});
