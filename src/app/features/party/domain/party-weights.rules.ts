import {
  ConfirmWeightsInput,
  ExactShare,
  PairMember,
  WeightBlock,
  WeightConfiguration,
  WeightParticipant,
  WeightsError,
  WeightsSnapshot,
} from './party-weights.model';

function invalid(): never {
  throw new WeightsError('INVALID_CONFIGURATION');
}
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;
const date = (value: unknown): value is string => text(value) && Number.isFinite(Date.parse(value));
const safe = (value: unknown, min = 1): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
const keys = (o: Record<string, unknown>, allowed: string[]) =>
  Object.keys(o).every((k) => allowed.includes(k)) && allowed.every((k) => Object.hasOwn(o, k));
export const isRequestId = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export function validateBlocks(
  value: unknown,
  participants: readonly WeightParticipant[],
): asserts value is WeightBlock[] {
  if (!Array.isArray(value) || !value.length || !participants.length) invalid();
  const expected = new Set(participants.map((p) => p.accountId));
  if (expected.size !== participants.length) invalid();
  const seen = new Set<string>();
  const account = (id: unknown) => {
    if (!text(id) || !expected.has(id) || seen.has(id)) invalid();
    seen.add(id as string);
  };
  for (const raw of value) {
    if (!record(raw) || !safe(raw['weight'])) invalid();
    if (raw['kind'] === 'single') {
      if (!keys(raw, ['kind', 'accountId', 'weight'])) invalid();
      account(raw['accountId']);
    } else if (raw['kind'] === 'pair') {
      if (
        !keys(raw, ['kind', 'members', 'weight']) ||
        !Array.isArray(raw['members']) ||
        raw['members'].length !== 2
      )
        invalid();
      for (const member of raw['members'] as unknown[]) {
        if (
          !record(member) ||
          !keys(
            member,
            Object.hasOwn(member, 'internalWeight')
              ? ['accountId', 'previousWeight', 'internalWeight']
              : ['accountId', 'previousWeight'],
          ) ||
          !safe(member['previousWeight']) ||
          (Object.hasOwn(member, 'internalWeight') && !safe(member['internalWeight']))
        )
          invalid();
        account(member['accountId']);
      }
    } else invalid();
  }
  if (seen.size !== expected.size) invalid();
}
export function validateSnapshot(value: unknown): WeightsSnapshot {
  if (
    !record(value) ||
    !text(value['partyId']) ||
    !text(value['ownerId']) ||
    value['phase'] !== 'WEIGHT_CONFIGURATION' ||
    !Array.isArray(value['participants'])
  )
    invalid();
  const participants = value['participants'] as unknown[];
  for (const p of participants)
    if (
      !record(p) ||
      !text(p['accountId']) ||
      !text(p['displayName']) ||
      !date(p['joinedAt']) ||
      (p['avatarUrl'] !== undefined && !text(p['avatarUrl']))
    )
      invalid();
  const people = participants as WeightParticipant[];
  if (!people.some((p) => p.accountId === value['ownerId'])) invalid();
  const c = value['configuration'];
  if (!record(c) || c['partyId'] !== value['partyId'] || !safe(c['revision'], 0)) invalid();
  validateBlocks(c['blocks'], people);
  if (c['revision'] === 0) {
    if (
      c['confirmedAt'] !== null ||
      c['confirmedBy'] !== null ||
      c['lastRequestId'] !== null ||
      c['lastExpectedRevision'] !== null
    )
      invalid();
  } else if (
    !date(c['confirmedAt']) ||
    c['confirmedBy'] !== value['ownerId'] ||
    !isRequestId(c['lastRequestId']) ||
    !safe(c['lastExpectedRevision'], 0) ||
    c['lastExpectedRevision'] !== Number(c['revision']) - 1
  )
    invalid();
  return {
    partyId: value['partyId'] as string,
    ownerId: value['ownerId'] as string,
    phase: 'WEIGHT_CONFIGURATION',
    participants: people.map((p) => ({ ...p })),
    configuration: {
      partyId: c['partyId'] as string,
      revision: c['revision'] as number,
      blocks: cloneBlocks(c['blocks'] as WeightBlock[]),
      confirmedAt: c['confirmedAt'] as string | null,
      confirmedBy: c['confirmedBy'] as string | null,
      lastRequestId: c['lastRequestId'] as string | null,
      lastExpectedRevision: c['lastExpectedRevision'] as number | null,
    },
  };
}
export function validateCommand(input: ConfirmWeightsInput): void {
  if (!text(input.partyId) || !safe(input.expectedRevision, 0) || !isRequestId(input.requestId))
    throw new WeightsError('INVALID_REQUEST');
}
export function cloneBlocks(blocks: readonly WeightBlock[]): WeightBlock[] {
  return blocks.map((b) =>
    b.kind === 'single' ? { ...b } : { ...b, members: [{ ...b.members[0] }, { ...b.members[1] }] },
  );
}
export function canonicalBlocks(blocks: readonly WeightBlock[]): string {
  return JSON.stringify(
    blocks.map((b) =>
      b.kind === 'single'
        ? { kind: b.kind, accountId: b.accountId, weight: b.weight }
        : {
            kind: b.kind,
            members: b.members.map((m) => ({
              accountId: m.accountId,
              previousWeight: m.previousWeight,
              internalWeight: m.internalWeight,
            })),
            weight: b.weight,
          },
    ),
  );
}
export function initialConfiguration(
  partyId: string,
  people: readonly WeightParticipant[],
): WeightConfiguration {
  if (!people.length) invalid();
  const blocks: WeightBlock[] = [...people]
    .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt) || a.accountId.localeCompare(b.accountId))
    .map((p) => ({ kind: 'single', accountId: p.accountId, weight: 1 }));
  validateBlocks(blocks, people);
  return {
    partyId,
    revision: 0,
    blocks,
    confirmedAt: null,
    confirmedBy: null,
    lastRequestId: null,
    lastExpectedRevision: null,
  };
}
export const blockKey = (b: WeightBlock): string =>
  b.kind === 'single'
    ? `single:${b.accountId}`
    : `pair:${b.members[0].accountId}:${b.members[1].accountId}`;
export function adjustWeight(
  blocks: readonly WeightBlock[],
  key: string,
  delta: 1 | -1,
): WeightBlock[] {
  return blocks.map((b) => {
    const weight = b.weight + delta;
    return blockKey(b) === key && safe(weight) ? { ...b, weight } : b;
  });
}
export const internalWeightOf = (member: PairMember) => member.internalWeight ?? 1;

export function adjustInternalWeight(
  blocks: readonly WeightBlock[],
  key: string,
  accountId: string,
  delta: 1 | -1,
): WeightBlock[] {
  const adjust = (member: PairMember): PairMember => {
    const weight = internalWeightOf(member) + delta;
    return member.accountId === accountId && safe(weight)
      ? { ...member, internalWeight: weight }
      : member;
  };
  return blocks.map((block) =>
    block.kind === 'pair' && blockKey(block) === key
      ? { ...block, members: [adjust(block.members[0]), adjust(block.members[1])] }
      : block,
  );
}

export function joinWeights(
  blocks: readonly WeightBlock[],
  source: string,
  target: string,
): WeightBlock[] {
  const a = blocks.find((b) => b.kind === 'single' && b.accountId === source),
    b = blocks.find((b) => b.kind === 'single' && b.accountId === target);
  if (source === target || a?.kind !== 'single' || b?.kind !== 'single') return cloneBlocks(blocks);
  return blocks
    .filter((x) => x !== a)
    .map((x) =>
      x === b
        ? {
            kind: 'pair',
            weight: 1,
            members: [
              { accountId: target, previousWeight: b.weight, internalWeight: b.weight },
              { accountId: source, previousWeight: a.weight, internalWeight: a.weight },
            ],
          }
        : x,
    );
}
export function separateWeights(blocks: readonly WeightBlock[], key: string): WeightBlock[] {
  return blocks.flatMap((b) =>
    b.kind === 'pair' && blockKey(b) === key
      ? b.members.map((m) => ({
          kind: 'single' as const,
          accountId: m.accountId,
          weight: m.previousWeight,
        }))
      : [b],
  );
}
export function exactShares(blocks: readonly WeightBlock[]): ExactShare[] {
  const total = blocks.reduce((sum, block) => sum + BigInt(block.weight), 0n);
  if (total <= 0n) invalid();
  const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b));
  const share = (accountId: string, numerator: bigint, denominator: bigint): ExactShare => {
    const divisor = gcd(numerator, denominator);
    return { accountId, numerator: numerator / divisor, denominator: denominator / divisor };
  };
  return blocks.flatMap((block) => {
    const groupWeight = BigInt(block.weight);
    if (block.kind === 'single') return [share(block.accountId, groupWeight, total)];
    const internalTotal = block.members.reduce(
      (sum, member) => sum + BigInt(internalWeightOf(member)),
      0n,
    );
    return block.members.map((member) =>
      share(
        member.accountId,
        groupWeight * BigInt(internalWeightOf(member)),
        total * internalTotal,
      ),
    );
  });
}
