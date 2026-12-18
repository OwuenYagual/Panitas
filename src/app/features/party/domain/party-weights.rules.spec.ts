import { describe, it, expect } from 'vitest';
import { weightsFixture, pairedFixture, personId } from '../testing/party-weights.fixtures';
import {
  adjustInternalWeight,
  canonicalBlocks,
  adjustWeight,
  joinWeights,
  separateWeights,
  exactShares,
  blockKey,
} from './party-weights.rules';

describe('weights rules', () => {
  it('changes only the selected individual and enforces bounds without mutation', () => {
    const blocks = weightsFixture().configuration.blocks;
    const next = adjustWeight(blocks, blockKey(blocks[0]), 1);
    expect(next[0].weight).toBe(2);
    expect(blocks[0].weight).toBe(1);
    expect(next[1]).toEqual(blocks[1]);
    expect(adjustWeight(blocks, blockKey(blocks[0]), -1)).toEqual(blocks);
    next[0].weight = Number.MAX_SAFE_INTEGER;
    expect(adjustWeight(next, blockKey(next[0]), 1)).toEqual(next);
  });
  it('pairs at the target and restores previous weights in target/source order', () => {
    const b = weightsFixture().configuration.blocks;
    b[0].weight = 2;
    b[1].weight = 3;
    const joined = joinWeights(b, personId(0), personId(1));
    expect(joined).toHaveLength(2);
    expect(joined[0]).toMatchObject({
      kind: 'pair',
      weight: 1,
      members: [
        { accountId: personId(1), previousWeight: 3 },
        { accountId: personId(0), previousWeight: 2 },
      ],
    });
    const adjusted = adjustWeight(joined, blockKey(joined[0]), 1);
    expect(separateWeights(adjusted, blockKey(adjusted[0]))).toEqual([b[1], b[0], b[2]]);
    expect(b).toHaveLength(3);
  });
  it('edits the internal ratio independently and persists it in the confirmation payload', () => {
    const blocks = pairedFixture().configuration.blocks;
    const key = blockKey(blocks[0]);
    const before = exactShares(blocks);
    const changed = adjustInternalWeight(blocks, key, personId(0), 1);
    expect(changed[0].weight).toBe(blocks[0].weight);
    expect(exactShares(changed)).toEqual([
      { accountId: personId(0), numerator: 2n, denominator: 9n },
      { accountId: personId(1), numerator: 1n, denominator: 9n },
      before[2],
    ]);
    expect(JSON.parse(canonicalBlocks(changed))[0].members[0]).toMatchObject({
      previousWeight: 2,
      internalWeight: 2,
    });
    expect(canonicalBlocks(changed)).not.toBe(canonicalBlocks(blocks));
  });
  it('invalid/self/third person joins do not change state', () => {
    const b = weightsFixture().configuration.blocks;
    expect(joinWeights(b, personId(0), personId(0))).toEqual(b);
    const p = pairedFixture().configuration.blocks;
    expect(joinWeights(p, personId(2), personId(0))).toEqual(p);
    expect(separateWeights(b, blockKey(b[0]))).toEqual(b);
  });
  it('computes exact shares for pairs and large sums before any Number addition', () => {
    const p = pairedFixture().configuration.blocks;
    expect(exactShares(p).map((s) => [s.numerator, s.denominator])).toEqual([
      [1n, 6n],
      [1n, 6n],
      [2n, 3n],
    ]);
    const b = weightsFixture().configuration.blocks;
    b.forEach((x) => (x.weight = Number.MAX_SAFE_INTEGER));
    expect(exactShares(b).map((s) => [s.numerator, s.denominator])).toEqual([
      [1n, 3n],
      [1n, 3n],
      [1n, 3n],
    ]);
    expect(exactShares(weightsFixture(1).configuration.blocks)[0].numerator).toBe(1n);
  });
});
