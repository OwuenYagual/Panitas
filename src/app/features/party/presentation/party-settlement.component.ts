import {
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  Coverage,
  CoverageScope,
  SettlementRow,
  exactMoney,
} from '../domain/party-settlement.model';
import { coverageConflict, coverageLines } from '../domain/party-settlement.rules';
import { settlementSummary } from '../domain/party-settlement-summary';
import { shareSettlement } from '../data/party-settlement-share';
import { PartySettlementFacade } from './party-settlement.facade';

@Component({
  selector: 'app-party-settlement',
  standalone: true,
  imports: [FormsModule],
  providers: [PartySettlementFacade],
  templateUrl: './party-settlement.component.html',
  styleUrl: './party-settlement.component.scss',
})
export class PartySettlementComponent implements OnInit, OnDestroy {
  readonly partyId = input.required<string>();
  readonly accountId = input.required<string>();
  readonly startClosing = input(false);
  readonly back = output<void>();
  readonly finalized = output<void>();
  readonly facade = inject(PartySettlementFacade);
  readonly closing = signal(false);
  readonly offering = signal(false);
  readonly scope = signal<CoverageScope>('person');
  readonly target = signal('');
  readonly copied = signal(false);
  readonly selectable = signal('');
  readonly noticesOpen = signal(false);
  readonly view = this.facade.detail;
  readonly host = computed(() => this.accountId() === this.view()?.party.ownerId);
  readonly readOnly = computed(() => this.view()?.party.phase === 'FINALIZED');
  readonly disabled = computed(
    () => !this.facade.connected() || this.facade.busy() || this.readOnly(),
  );
  readonly options = computed(() => {
    const v = this.view();
    if (!v) return [];
    if (this.scope() === 'bill') return v.bills.map((b) => ({ value: b.id, label: b.title }));
    if (this.scope() === 'pair')
      return v.pairs.map((ids) => ({
        value: ids.join(','),
        label: ids.map((id) => this.name(id)).join(' + '),
      }));
    return v.participants
      .filter((p) => p.accountId !== this.accountId())
      .map((p) => ({ value: p.accountId, label: p.displayName }));
  });
  readonly targetIds = computed(() =>
    this.scope() === 'party' || !this.target() ? [] : this.target().split(','),
  );
  readonly quote = computed(() => {
    const v = this.view();
    if (!v) return [];
    try {
      const lines = coverageLines(v, this.accountId(), this.scope(), this.targetIds());
      return coverageConflict(v, this.accountId(), lines) ? [] : lines;
    } catch {
      return [];
    }
  });
  readonly unread = computed(() => this.facade.notices().filter((n) => !n.readAt).length);
  readonly pendingCount = computed(
    () => this.view()?.coverages.filter((c) => c.status === 'pending').length ?? 0,
  );

  ngOnInit() {
    this.closing.set(this.startClosing());
    this.facade.open(this.partyId());
  }
  ngOnDestroy() {
    this.facade.dispose();
  }
  money(cents: string) {
    return exactMoney(cents, this.view()?.party.currencyCode ?? '');
  }
  name(id: string) {
    return this.view()?.participants.find((p) => p.accountId === id)?.displayName ?? '';
  }
  billName(id: string) {
    return this.view()?.bills.find((b) => b.id === id)?.title ?? '';
  }
  isBeneficiary(c: Coverage) {
    return c.lines.some((l) => l.beneficiaryId === this.accountId());
  }
  missing(c: Coverage) {
    return [...new Set(c.lines.map((l) => l.beneficiaryId))]
      .filter((id) => !c.approvals.includes(id))
      .map((id) => this.name(id))
      .join(', ');
  }
  coverageStatus(status: string) {
    return (
      {
        pending: 'Pendiente',
        confirmed: 'Confirmada',
        rejected: 'Rechazada',
        cancelled: 'Cancelada',
        expired: 'Caducada',
        accepted: 'Aceptación registrada',
        received: 'Oferta recibida',
        adjusted: 'Cobertura ajustada',
      } as Record<string, string>
    )[status];
  }
  scopeLabel(scope: CoverageScope) {
    return { person: 'Participante', pair: 'Grupo', bill: 'Cuenta', party: 'Salida' }[scope];
  }
  coverageTotal(lines: Coverage['lines']) {
    return this.money(String(lines.reduce((sum, line) => sum + BigInt(line.cents), 0n)));
  }
  totalQuote() {
    return this.coverageTotal(this.quote());
  }
  newQuote() {
    const own =
      this.view()?.participants.find((p) => p.accountId === this.accountId())?.assignedCents ?? '0';
    return this.money(String(this.quote().reduce((sum, l) => sum + BigInt(l.cents), BigInt(own))));
  }
  activeCoverages() {
    return this.view()?.coverages.filter((c) => c.status === 'confirmed') ?? [];
  }
  paymentLabel(row: SettlementRow) {
    if (row.accountId === this.view()?.party.ownerId) return 'Anfitrión';
    if (row.assignedCents === '0') return row.originalCents === '0' ? 'Sin cuota' : 'Cubierto';
    return { pending: 'Pendiente', reported: 'Pendiente de confirmar', paid: 'Pagado' }[
      row.paymentStatus
    ];
  }
  async offer() {
    if (!this.quote().length) return;
    await this.facade.act({ kind: 'offer', scope: this.scope(), target: this.targetIds() });
    if (!this.facade.error()) this.offering.set(false);
  }
  async close() {
    await this.facade.act({ kind: 'finalize' });
    if (!this.facade.error()) {
      this.closing.set(false);
      this.finalized.emit();
    }
  }
  async share() {
    const view = this.view();
    if (!view) return;
    this.copied.set(false);
    this.selectable.set('');
    const text = settlementSummary(view);
    const result = await shareSettlement(text);
    this.copied.set(result === 'copied');
    if (result === 'manual') this.selectable.set(text);
  }
}
