import { exactMoney, SettlementSnapshot } from './party-settlement.model';

export function settlementSummary(view: SettlementSnapshot): string {
  const date = (view.party.finalizedAt ?? view.party.createdAt).slice(0, 10);
  const money = (cents: string) => exactMoney(cents, view.party.currencyCode);
  const lines = [
    [view.party.name, date, view.party.finalizedAt ? 'Finalizada' : 'Provisional'].join(' · '),
    'Total ' + money(view.totalCents),
    ...view.bills.map((b) => b.title + ' · ' + money(b.totalCents)),
  ];
  for (const row of view.participants) {
    const details: string[] = [];
    for (const c of view.coverages.filter((c) => c.status === 'confirmed')) {
      for (const l of c.lines.filter((l) => !l.invalidated)) {
        if (l.beneficiaryId === row.accountId) {
          const payer = view.participants.find((p) => p.accountId === c.payerId);
          details.push('Cubierto por ' + payer?.displayName + ' ' + money(l.cents));
        } else if (c.payerId === row.accountId) {
          const beneficiary = view.participants.find((p) => p.accountId === l.beneficiaryId);
          details.push('Cubre a ' + beneficiary?.displayName + ' ' + money(l.cents));
        }
      }
    }
    const status =
      row.accountId === view.party.ownerId
        ? 'Anfitrión'
        : row.assignedCents === '0'
          ? row.originalCents === '0'
            ? 'Sin cuota'
            : 'Cubierto'
          : { pending: 'Pendiente', reported: 'Pendiente de confirmar', paid: 'Pagado' }[
              row.paymentStatus
            ];
    lines.push(
      [
        row.displayName,
        money(row.assignedCents),
        status,
        row.accountId === view.party.ownerId
          ? 'Por cobrar ' + money(view.receivableCents)
          : 'Saldo ' + money(row.dueCents),
        ...details,
      ].join(' · '),
    );
  }
  return lines.join('\n');
}
