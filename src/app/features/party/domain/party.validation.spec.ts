import { describe, expect, it } from 'vitest';
import { validateCreateParty, validateDisplayName, validateRoomCode } from './party.validation';

describe('party validation', () => {
  it('requires a name, supported currency code shape, and valid date', () => {
    expect(
      validateCreateParty({ name: '', currencyCode: '', startsAt: '', description: '' }),
    ).toEqual({
      name: 'Escribe un nombre para la salida.',
      currencyCode: 'Elige una moneda válida.',
      startsAt: 'Indica una fecha y hora válidas.',
    });
  });
  it('enforces the name and description limits from the party model', () => {
    expect(
      validateCreateParty({
        name: 'N'.repeat(81),
        currencyCode: 'USD',
        startsAt: '2026-12-18T18:00',
        description: '',
      }).name,
    ).toContain('80');
    expect(
      validateCreateParty({
        name: 'Party',
        currencyCode: 'USD',
        startsAt: '2026-12-18T18:00',
        description: 'D'.repeat(241),
      }).description,
    ).toContain('240');
  });
  it('accepts a complete create form and ignores blank optional description', () => {
    expect(
      validateCreateParty({
        name: ' Bolos ',
        currencyCode: 'USD',
        startsAt: '2026-12-18T18:00',
        description: '',
      }),
    ).toEqual({});
  });
  it('requires a non-empty profile name up to forty characters', () => {
    expect(validateDisplayName('   ')).toContain('nombre');
    expect(validateDisplayName('P'.repeat(41))).toContain('40');
    expect(validateDisplayName('Pani')).toBeNull();
  });
  it('accepts only six digit room codes', () => {
    expect(validateRoomCode('123456')).toBeNull();
    expect(validateRoomCode('12A456')).not.toBeNull();
    expect(validateRoomCode('12345')).not.toBeNull();
  });
});
