import { beforeEach, describe, expect, it } from 'vitest';
import { DemoAuthAdapter } from './demo-auth.adapter';

beforeEach(() => localStorage.clear());

describe('DemoAuthAdapter', () => {
  it('creates an account with a profile and restores the session', async () => {
    const adapter = new DemoAuthAdapter();
    const profile = await adapter.signUpWithEmail('pani@example.com', 'password123', 'Pani');
    expect(profile.displayName).toBe('Pani');
    expect(adapter.currentAccount()?.id).toBe(profile.id);
  });
  it('rejects duplicate email registration and invalid credentials', async () => {
    const adapter = new DemoAuthAdapter();
    await adapter.signUpWithEmail('pani@example.com', 'password123', 'Pani');
    await expect(
      adapter.signUpWithEmail('pani@example.com', 'password123', 'Pani 2'),
    ).rejects.toMatchObject({ code: 'EMAIL_IN_USE' });
    adapter.signOut();
    await expect(adapter.signInWithEmail('pani@example.com', 'wrongpass')).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
  });
});
