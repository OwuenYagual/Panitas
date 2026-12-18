import { describe, expect, it } from 'vitest';
import { validateDisplayName } from '../../features/party/domain/party.validation';

describe('profile display name validation', () => {
  it('requires a visible name and limits it to forty characters', () => {
    expect(validateDisplayName('')).toBeTruthy();
    expect(validateDisplayName('  ')).toBeTruthy();
    expect(validateDisplayName('A'.repeat(41))).toBeTruthy();
    expect(validateDisplayName('Ana')).toBeNull();
  });
});
