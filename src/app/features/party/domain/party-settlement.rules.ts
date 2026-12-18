import {
  Coverage,
  CoverageLine,
  CoverageScope,
  PaymentStatus,
  SettlementBill,
  SettlementPerson,
  SettlementRow,
  SettlementSnapshot,
} from './party-settlement.model';

export function projectSettlement(
  ownerId: string,
  people: SettlementPerson[],
  bills: SettlementBill[],
  payments: Record<string, PaymentStatus>,
  coverages: Coverage[],
) {
  const original = new Map<string, bigint>();
  for (const bill of bills) {
    for (const [id, cents] of Object.entries(bill.allocations)) {
      original.set(id, (original.get(id) ?? 0n) + BigInt(cents));
    }
  }
  const assigned = new Map(original);
  for (const coverage of coverages.filter((c) => c.status === 'confirmed')) {
    for (const line of coverage.lines.filter((l) => !l.invalidated)) {
      const cents = BigInt(line.cents);
      assigned.set(line.beneficiaryId, (assigned.get(line.beneficiaryId) ?? 0n) - cents);
      assigned.set(coverage.payerId, (assigned.get(coverage.payerId) ?? 0n) + cents);
    }
  }
  const participants: SettlementRow[] = people.map((person) => {
    const id = person.accountId;
    const cents = assigned.get(id) ?? 0n;
    const paymentStatus = payments[id] ?? 'pending';
    return {
      ...person,
      originalCents: String(original.get(id) ?? 0n),
      assignedCents: String(cents),
      dueCents: id === ownerId || paymentStatus === 'paid' ? '0' : String(cents),
      paymentStatus,
    };
  });
  return {
    participants,
    totalCents: String(bills.reduce((total, bill) => total + BigInt(bill.totalCents), 0n)),
    receivableCents: String(participants.reduce((total, row) => total + BigInt(row.dueCents), 0n)),
  };
}

export function coverageLines(
  view: SettlementSnapshot,
  payer: string,
  scope: CoverageScope,
  target: string[],
): CoverageLine[] {
  const pair =
    scope === 'pair' &&
    view.pairs.some(
      (ids) => ids.length === target.length && ids.every((id) => target.includes(id)),
    );
  const valid =
    scope === 'party'
      ? target.length === 0
      : scope === 'pair'
        ? pair
        : target.length === 1 &&
          (scope === 'bill'
            ? view.bills.some((b) => b.id === target[0])
            : view.participants.some((p) => p.accountId === target[0]));
  if (!valid) throw new Error('INVALID_SCOPE');
  return view.bills
    .filter((b) => scope !== 'bill' || target.includes(b.id))
    .flatMap((bill) =>
      Object.entries(bill.allocations)
        .filter(
          ([id, cents]) =>
            id !== payer &&
            BigInt(cents) > 0n &&
            (scope === 'bill' || scope === 'party' || target.includes(id)),
        )
        .map(([beneficiaryId, cents]) => ({ billId: bill.id, beneficiaryId, cents })),
    )
    .sort(
      (a, b) => a.billId.localeCompare(b.billId) || a.beneficiaryId.localeCompare(b.beneficiaryId),
    );
}

export function coverageConflict(
  view: SettlementSnapshot,
  payer: string,
  lines: CoverageLine[],
): string | null {
  if (!lines.length) return 'INVALID_SCOPE';
  if (
    view.participants.some(
      (p) =>
        p.paymentStatus !== 'pending' &&
        (p.accountId === payer || lines.some((l) => l.beneficiaryId === p.accountId)),
    )
  )
    return 'PAYMENT_LOCKED';
  if (
    view.coverages.some(
      (c) =>
        c.status === 'confirmed' &&
        c.lines.some(
          (a) =>
            !a.invalidated &&
            lines.some((b) => a.billId === b.billId && a.beneficiaryId === b.beneficiaryId),
        ),
    )
  )
    return 'COVERAGE_CONFLICT';
  return null;
}
