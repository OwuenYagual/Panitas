import { describe, expect, it } from 'vitest';
import {
  allocationsFor,
  calculateCharge,
  makeBill,
  parseMoneyCents,
  validateDraft,
} from './party-bills.rules';
import { WeightBlock, WeightParticipant } from './party-weights.model';
const people: WeightParticipant[] = [
  { accountId: 'a', displayName: 'A', joinedAt: '2026-01-01' },
  { accountId: 'b', displayName: 'B', joinedAt: '2026-01-02' },
  { accountId: 'c', displayName: 'C', joinedAt: '2026-01-03' },
];
describe('party bills exact money', () => {
  it('parses cent values without float rounding', () => {
    expect(parseMoneyCents('10,01')).toBe(1001);
    expect(parseMoneyCents('0.03')).toBe(3);
  });
  it('rounds percentage half up and fixed charges in cents', () => {
    expect(calculateCharge(100, { kind: 'tip', mode: 'percent', basisPoints: 1000 })).toBe(10);
    expect(calculateCharge(1, { kind: 'tax', mode: 'percent', basisPoints: 5000 })).toBe(1);
  });
  it('rejects invalid input', () => {
    expect(() => parseMoneyCents('-1')).toThrow();
    expect(() =>
      validateDraft({ title: ' ', category: 'other', baseCents: 100, charge: { kind: 'none' } }),
    ).toThrow();
  });
  it('allocates exact cents deterministically across equal weights', () => {
    const out = allocationsFor(
      1000,
      [
        { kind: 'single', accountId: 'a', weight: 1 },
        { kind: 'single', accountId: 'b', weight: 1 },
        { kind: 'single', accountId: 'c', weight: 1 },
      ],
      people,
      'bill',
      1,
    );
    expect(out.map((x) => x.amountCents)).toEqual([334, 333, 333]);
    expect(out.reduce((n, x) => n + x.amountCents, 0)).toBe(1000);
  });
  it('splits three cents across a pair and a single without loss', () => {
    const out = allocationsFor(
      3,
      [
        {
          kind: 'pair',
          weight: 1,
          members: [
            { accountId: 'a', previousWeight: 1 },
            { accountId: 'b', previousWeight: 1 },
          ],
        },
        { kind: 'single', accountId: 'c', weight: 1 },
      ],
      people,
      'bill',
      1,
    );
    expect(out.map((x) => x.amountCents)).toEqual([1, 1, 1]);
  });
});

describe('bill boundaries', () => {
  const blocks = people.map(({ accountId }) => ({ kind: 'single' as const, accountId, weight: 1 }));
  it.each(['1.001', '1e2', '90071992547409.92', '', '1,2.3'])('rejects %s', (value) =>
    expect(() => parseMoneyCents(value)).toThrow(),
  );
  it('supports both percentage endpoints and fixed charges', () => {
    for (const basisPoints of [0, 10000])
      expect(calculateCharge(101, { kind: 'tax', mode: 'percent', basisPoints })).toBe(
        basisPoints ? 101 : 0,
      );
    expect(calculateCharge(101, { kind: 'tip', mode: 'fixed', fixedCents: 37 })).toBe(37);
  });
  it('rejects excessive percentage and unsafe total', () => {
    const draft = { title: 'Cena', category: 'other', baseCents: Number.MAX_SAFE_INTEGER } as const;
    expect(() =>
      validateDraft({ ...draft, charge: { kind: 'tax', mode: 'percent', basisPoints: 10001 } }),
    ).toThrow();
    expect(() =>
      makeBill(
        { ...draft, charge: { kind: 'tip', mode: 'fixed', fixedCents: 1 } },
        'bill',
        'party',
        blocks,
        people,
        1,
      ),
    ).toThrow();
  });
  it('breaks one-cent ties by join time then account ID independent of row order', () => {
    const reversed = [...people].reverse();
    for (const rows of [reversed, reversed.map((p) => ({ ...p, joinedAt: people[0].joinedAt }))]) {
      expect(allocationsFor(1, blocks, rows, 'bill', 1).filter((a) => a.amountCents)).toMatchObject(
        [{ accountId: 'a', amountCents: 1 }],
      );
    }
  });
});

describe('participants per bill', () => {
  const blocks = [
    {
      kind: 'pair',
      weight: 1,
      members: [
        { accountId: 'a', previousWeight: 3 },
        { accountId: 'b', previousWeight: 1 },
      ],
    },
    { kind: 'single', accountId: 'c', weight: 2 },
  ] satisfies WeightBlock[];
  const shares = (ids: string[]) =>
    allocationsFor(1001, blocks, people, 'bill', 1, ids).map((row) => row.amountCents);
  it('retains the same group quota with either remaining member', () => {
    expect(shares(['a', 'c'])).toEqual([334, 0, 667]);
    expect(shares(['b', 'c'])).toEqual([0, 334, 667]);
    expect(shares(['b'])).toEqual([0, 1001, 0]);
    expect(shares(['c'])).toEqual([0, 0, 1001]);
  });
  it('keeps the 50/50 split with both members and excludes others', () => {
    expect(shares(['a', 'b'])).toEqual([501, 500, 0]);
    expect(shares(['a', 'b', 'c'])).toEqual([167, 167, 667]);
  });
  it.each([[], ['other'], ['a', 'a']].map((ids) => ({ ids })))(
    'rejects invalid selection $ids',
    ({ ids }) => {
      expect(() => shares(ids)).toThrow(expect.objectContaining({ code: 'INVALID_BILL' }));
    },
  );
});

describe('hierarchical bill allocation', () => {
  const attendees = people.map((person, index) => ({
    ...person,
    displayName: ['Owen', 'Milu', 'Carlos'][index],
  }));
  function shares(total: number, owen: number, milu: number) {
    const blocks: WeightBlock[] = [
      {
        kind: 'pair',
        weight: 2,
        members: [
          { accountId: 'a', previousWeight: 7, internalWeight: owen },
          { accountId: 'b', previousWeight: 9, internalWeight: milu },
        ],
      },
      { kind: 'single', accountId: 'c', weight: 1 },
    ];
    return allocationsFor(total, blocks, attendees, 'bill', 1).map((row) => row.amountCents);
  }
  it.each([
    [1, 1, 3000, 3000],
    [2, 1, 4000, 2000],
    [10, 5, 4000, 2000],
  ])('keeps Carlos at $30 on $90 with Owen/Milu at %i/%i', (owen, milu, owenCents, miluCents) => {
    expect(shares(9000, owen, milu)).toEqual([owenCents, miluCents, 3000]);
  });
  it('assigns the external residual before distributing the internal residual', () => {
    expect(shares(4, 1, 1)).toEqual([2, 1, 1]);
    expect(shares(4, 1, 10)).toEqual([0, 3, 1]);
  });
});
