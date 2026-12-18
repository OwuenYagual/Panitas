import { describe, expect, it } from 'vitest';
import { validateRoomCode } from './party.validation';

describe('join party rules', () => {
  it('accepts only a six digit numeric room code', () => {
    expect(validateRoomCode('123456')).toBeNull();
    expect(validateRoomCode('ABC456')).toContain('6 números');
    expect(validateRoomCode('12345')).toContain('6 números');
  });
});
