import { internalWeightOf } from './party-weights.rules';
import {
  BillDraft,
  BillCharge,
  BillCategory,
  BillsError,
  PartyBill,
  BillAllocation,
} from './party-bills.model';
import { WeightBlock, WeightParticipant } from './party-weights.model';

const categories: BillCategory[] = ['restaurant', 'arcade', 'transport', 'drinks', 'other'];
const safeInt = (n: unknown, min = 0): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= min;
export function parseMoneyCents(value: string): number {
  const normalized = value.trim();
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(normalized)) throw new BillsError('INVALID_BILL');
  const [whole, fraction = ''] = normalized.replace(',', '.').split('.');
  const cents = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) throw new BillsError('INVALID_BILL');
  return Number(cents);
}
export function validateDraft(draft: BillDraft): void {
  if (
    !draft ||
    typeof draft.title !== 'string' ||
    draft.title.trim().length < 1 ||
    draft.title.trim().length > 40 ||
    !categories.includes(draft.category) ||
    !safeInt(draft.baseCents, 1)
  )
    throw new BillsError('INVALID_BILL');
  const c: BillCharge = draft.charge;
  if (!c || !['none', 'tip', 'tax'].includes(c.kind)) throw new BillsError('INVALID_BILL');
  if (c.kind === 'none') return;
  if (c.mode === 'percent' && safeInt(c.basisPoints) && c.basisPoints <= 10000) return;
  if (c.mode === 'fixed' && safeInt(c.fixedCents)) return;
  throw new BillsError('INVALID_BILL');
}
export function calculateCharge(baseCents: number, charge: BillCharge): number {
  if (!safeInt(baseCents, 1)) throw new BillsError('INVALID_BILL');
  if (charge.kind === 'none') return 0;
  const base = BigInt(baseCents);
  const amount =
    charge.mode === 'fixed'
      ? BigInt(charge.fixedCents)
      : (base * BigInt(charge.basisPoints) + 5000n) / 10000n;
  if (amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new BillsError('INVALID_BILL');
  return Number(amount);
}
export function allocationsFor(
  totalCents: number,
  blocks: readonly WeightBlock[],
  people: readonly WeightParticipant[],
  billId: string,
  weightRevision: number,
  includedParticipantIds?: readonly string[] | null,
): BillAllocation[] {
  if (!safeInt(totalCents, 1) || !blocks.length || !people.length) {
    throw new BillsError('INVALID_BILL');
  }
  const members = new Set(people.map((person) => person.accountId));
  if (includedParticipantIds != null && !Array.isArray(includedParticipantIds)) {
    throw new BillsError('INVALID_BILL');
  }
  const included = includedParticipantIds == null ? members : new Set(includedParticipantIds);
  if (
    !included.size ||
    (includedParticipantIds != null &&
      (included.size !== includedParticipantIds.length ||
        [...included].some((id) => !members.has(id))))
  ) {
    throw new BillsError('INVALID_BILL');
  }

  const activePeople = new Map(
    people
      .filter((person) => included.has(person.accountId))
      .map((person) => [person.accountId, person]),
  );
  const groups = blocks.flatMap((block) => {
    const members =
      block.kind === 'single'
        ? [{ accountId: block.accountId, weight: 1 }]
        : block.members.map((member) => ({
            accountId: member.accountId,
            weight: internalWeightOf(member),
          }));
    const active = members
      .flatMap((member) => {
        const person = activePeople.get(member.accountId);
        return person ? [{ ...person, weight: BigInt(member.weight) }] : [];
      })
      .sort(compareParticipants);
    return active.length
      ? [{ anchor: active[0], weight: BigInt(block.weight), members: active }]
      : [];
  });
  if (
    new Set(groups.flatMap((group) => group.members.map((member) => member.accountId))).size !==
    included.size
  ) {
    throw new BillsError('INVALID_BILL');
  }

  const amounts = new Map<string, number>();
  for (const { entry: group, cents } of apportion(BigInt(totalCents), groups, (a, b) =>
    compareParticipants(a.anchor, b.anchor),
  )) {
    for (const { entry: member, cents: share } of apportion(
      cents,
      group.members,
      compareParticipants,
    )) {
      amounts.set(member.accountId, Number(share));
    }
  }
  return people.map(({ accountId }) => ({
    billId,
    accountId,
    amountCents: amounts.get(accountId) ?? 0,
    weightRevision,
  }));
}

function compareParticipants(a: WeightParticipant, b: WeightParticipant): number {
  return a.joinedAt.localeCompare(b.joinedAt) || a.accountId.localeCompare(b.accountId);
}

function apportion<T extends { weight: bigint }>(
  total: bigint,
  entries: readonly T[],
  tieBreak: (a: T, b: T) => number,
) {
  const denominator = entries.reduce((sum, entry) => sum + entry.weight, 0n);
  if (denominator <= 0n) throw new BillsError('INVALID_BILL');
  const ranked = entries
    .map((entry) => {
      const product = total * entry.weight;
      return { entry, cents: product / denominator, remainder: product % denominator };
    })
    .sort((a, b) =>
      a.remainder === b.remainder ? tieBreak(a.entry, b.entry) : a.remainder > b.remainder ? -1 : 1,
    );
  let residual = total - ranked.reduce((sum, row) => sum + row.cents, 0n);
  for (const row of ranked) {
    if (residual === 0n) break;
    row.cents++;
    residual--;
  }
  return ranked;
}

export function makeBill(
  draft: BillDraft,
  id: string,
  partyId: string,
  blocks: readonly WeightBlock[],
  people: readonly WeightParticipant[],
  weightRevision: number,
  now = new Date().toISOString(),
): PartyBill {
  validateDraft(draft);
  const title = draft.title.trim(),
    chargeCents = calculateCharge(draft.baseCents, draft.charge),
    totalCents = draft.baseCents + chargeCents;
  if (!safeInt(totalCents, 1)) throw new BillsError('INVALID_BILL');
  return {
    ...draft,
    title,
    id,
    partyId,
    chargeCents,
    totalCents,
    weightRevision,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    allocations: allocationsFor(
      totalCents,
      blocks,
      people,
      id,
      weightRevision,
      draft.includedParticipantIds,
    ),
  };
}
export function balancesFor(
  bills: readonly PartyBill[],
  people: readonly WeightParticipant[],
): { accountId: string; amountCents: number }[] {
  return people.map((p) => ({
    accountId: p.accountId,
    amountCents: bills
      .filter((b) => !b.deletedAt)
      .flatMap((b) => b.allocations)
      .filter((a) => a.accountId === p.accountId)
      .reduce((n, a) => n + a.amountCents, 0),
  }));
}
