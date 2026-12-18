import { describe, expect, it } from 'vitest';
import { settlementBills, settlementPeople } from '../testing/party-settlement.fixtures';
import { projectSettlement } from './party-settlement.rules';

describe('liquidación exacta', () => {
  it('suma cuotas persistidas y conserva exclusiones', () => {
    const view = projectSettlement('host', settlementPeople, settlementBills, {}, []);
    expect(view.totalCents).toBe('1301');
    expect(view.receivableCents).toBe('867');
    expect(view.participants.map(p => p.assignedCents)).toEqual(['434', '422', '445']);
  });
  it('conserva centavos al superar el entero seguro de JavaScript', () => {
    const view = projectSettlement('host', settlementPeople, [
      { id: '1', title: '1', totalCents: '9007199254740991', allocations: { ana: '9007199254740991' } },
      { id: '2', title: '2', totalCents: '2', allocations: { ana: '2' } },
    ], {}, []);
    expect(view.receivableCents).toBe('9007199254740993');
  });
  it('conserva la deuda hasta que el anfitrión confirma', () => {
    expect(projectSettlement('host', settlementPeople, settlementBills, { ana: 'reported' }, []).receivableCents).toBe('867');
    expect(projectSettlement('host', settlementPeople, settlementBills, { ana: 'paid' }, []).receivableCents).toBe('445');
  });
});
