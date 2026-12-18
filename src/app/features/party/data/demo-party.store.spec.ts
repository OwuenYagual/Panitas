import { beforeEach, describe, it, expect, vi } from 'vitest';
import { DemoPartyStore, PARTIES_KEY } from './demo-party.store';
import { serialWriter, storedFixture } from '../testing/party-weights.store-fixtures';

describe('demo party store', () => {
  beforeEach(() => localStorage.clear());
  it('serializes writers and rereads the latest whole document', async () => {
    const writer = serialWriter();
    const a = new DemoPartyStore(writer),
      b = new DemoPartyStore(writer);
    await Promise.all([
      a.write((rows) => {
        rows.push(storedFixture());
      }),
      b.write((rows) => {
        rows.push({ ...storedFixture(), id: 'another-party' });
      }),
    ]);
    expect(a.read()).toHaveLength(2);
  });
  it('does not replace corrupt state with empty data', async () => {
    localStorage.setItem(PARTIES_KEY, 'invalid json');
    const s = new DemoPartyStore(serialWriter());
    await expect(
      s.write((rows) => {
        rows.push(storedFixture());
      }),
    ).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE' });
    expect(localStorage.getItem(PARTIES_KEY)).toBe('invalid json');
  });
  it('fails clearly when native locks are unavailable', async () => {
    vi.stubGlobal('navigator', {});
    await expect(new DemoPartyStore().write(() => undefined)).rejects.toMatchObject({
      code: 'STORAGE_UNAVAILABLE',
    });
    vi.unstubAllGlobals();
  });
  it('never persists a failed mutation', async () => {
    const s = new DemoPartyStore(serialWriter());
    await s.write((rows) => {
      rows.push(storedFixture());
    });
    const before = localStorage.getItem(PARTIES_KEY);
    await expect(
      s.write((rows) => {
        rows.splice(0);
        throw new Error('fail');
      }),
    ).rejects.toThrow('fail');
    expect(localStorage.getItem(PARTIES_KEY)).toBe(before);
  });
});
