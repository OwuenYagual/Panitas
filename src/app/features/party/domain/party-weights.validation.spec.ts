import { describe, it, expect } from 'vitest';
import { weightsFixture, pairedFixture } from '../testing/party-weights.fixtures';
import { validateSnapshot, validateBlocks, initialConfiguration } from './party-weights.rules';

describe('weights integrity', () => {
  it('accepts valid singles, pairs and large complete lists', () => {
    for (const snapshot of [
      weightsFixture(1),
      weightsFixture(3),
      weightsFixture(6),
      weightsFixture(50),
      pairedFixture(),
    ])
      expect(validateSnapshot(snapshot)).toEqual(snapshot);
  });
  it('initializes deterministically without confirming', () => {
    const s = weightsFixture();
    expect(initialConfiguration(s.partyId, [...s.participants].reverse())).toEqual(s.configuration);
  });
  it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid weight %s',
    (weight) => {
      const s = weightsFixture();
      s.configuration.blocks[0].weight = weight;
      expect(() => validateSnapshot(s)).toThrow();
    },
  );
  it('rejects missing, duplicated and foreign accounts and malformed pairs', () => {
    const s = weightsFixture();
    for (const blocks of [
      [],
      s.configuration.blocks.slice(1),
      [...s.configuration.blocks, s.configuration.blocks[0]],
      [{ kind: 'single', accountId: 'foreign', weight: 1 }],
      [{ kind: 'pair', members: [], weight: 1 }],
    ]) {
      expect(() => validateBlocks(blocks, s.participants)).toThrow();
    }
    const p = pairedFixture();
    const first = p.configuration.blocks[0];
    if (first.kind !== 'pair') throw new Error('fixture');
    first.members[1].accountId = first.members[0].accountId;
    expect(() => validateSnapshot(p)).toThrow();
  });
  it('rejects unknown fields, corrupt snapshots, wrong phase and inconsistent metadata', () => {
    for (const s of [
      null,
      {},
      { ...weightsFixture(), phase: 'LOBBY_OPEN' },
      { ...weightsFixture(), ownerId: 'foreign' },
    ])
      expect(() => validateSnapshot(s)).toThrow();
    const s = weightsFixture();
    Object.assign(s.configuration.blocks[0], { secret: 'unexpected' });
    expect(() => validateSnapshot(s)).toThrow();
    const r = weightsFixture();
    r.configuration.confirmedAt = 'invalid';
    expect(() => validateSnapshot(r)).toThrow();
  });
});
