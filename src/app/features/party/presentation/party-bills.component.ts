import { Component, OnChanges, OnDestroy, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PartyBillsFacade } from './party-bills.facade';
import { BillCategory, BillCharge, BillDraft } from '../domain/party-bills.model';
import { parseMoneyCents } from '../domain/party-bills.rules';
@Component({
  selector: 'app-party-bills',
  standalone: true,
  imports: [FormsModule],
  providers: [PartyBillsFacade],
  templateUrl: './party-bills.component.html',
  styleUrl: './party-bills.component.scss',
})
export class PartyBillsComponent implements OnChanges, OnDestroy {
  readonly partyId = input.required<string>();
  readonly facade = inject(PartyBillsFacade);
  readonly title = signal('');
  readonly category = signal<BillCategory>('restaurant');
  readonly amount = signal('');
  readonly chargeKind = signal<'none' | 'tip' | 'tax'>('none');
  readonly chargeMode = signal<'percent' | 'fixed'>('percent');
  readonly chargeValue = signal('');
  readonly formOpen = signal(false);

  readonly includedParticipantIds = signal<string[] | null>(null);

  private editingRevision: number | null = null;
  locked() {
    return this.facade.busy() || this.facade.impact() !== null;
  }

  ngOnDestroy() {
    this.facade.dispose();
  }

  ngOnChanges() {
    this.facade.cancelImpact();
    this.facade.edit(null);
    this.editingRevision = null;
    this.includedParticipantIds.set(null);
    this.formOpen.set(false);
    void this.facade.open(this.partyId());
  }

  toggleCreateForm() {
    if (this.locked()) return;
    if (this.formOpen() && !this.facade.editing()) {
      this.formOpen.set(false);
      return;
    }
    this.facade.edit(null);
    this.title.set('');
    this.category.set('restaurant');
    this.amount.set('');
    this.chargeKind.set('none');
    this.chargeMode.set('percent');
    this.chargeValue.set('');
    this.includedParticipantIds.set(null);
    this.formOpen.set(true);
  }

  customizeParticipants(enabled: boolean) {
    this.includedParticipantIds.set(
      enabled
        ? (this.facade.snapshot()?.participants ?? []).map((person) => person.accountId)
        : null,
    );
  }

  setParticipant(id: string, checked: boolean) {
    this.includedParticipantIds.update((selected) => {
      if (!selected) return null;
      const ids = new Set(selected);
      if (checked) ids.add(id);
      else ids.delete(id);
      return [...ids];
    });
  }

  get charge(): BillCharge {
    if (this.chargeKind() === 'none') return { kind: 'none' };
    const value = this.chargeValue().trim();
    const n = Number(value.replace(',', '.'));
    return this.chargeMode() === 'percent'
      ? {
          kind: this.chargeKind() as 'tip' | 'tax',
          mode: 'percent',
          basisPoints: Math.round(n * 100),
        }
      : {
          kind: this.chargeKind() as 'tip' | 'tax',
          mode: 'fixed',
          fixedCents: parseMoneyCents(value || '0'),
        };
  }
  get preview(): string {
    try {
      const c = this.charge;
      if (c.kind === 'none') return (parseMoneyCents(this.amount()) / 100).toFixed(2);
      const base = parseMoneyCents(this.amount());
      const cents =
        c.mode === 'fixed'
          ? c.fixedCents
          : Number((BigInt(base) * BigInt(c.basisPoints) + 5000n) / 10000n);
      return ((base + cents) / 100).toFixed(2);
    } catch {
      return '0.00';
    }
  }
  async save() {
    if (this.locked() || this.includedParticipantIds()?.length === 0) return;
    try {
      const draft: BillDraft = {
        title: this.title(),
        category: this.category(),
        baseCents: parseMoneyCents(this.amount()),
        charge: this.charge,
        includedParticipantIds: this.includedParticipantIds(),
      };
      if (await this.facade.mutate('create', draft)) this.formOpen.set(false);
    } catch {
      this.facade.error.set('Revisa el monto y el cargo.');
    }
  }
  totalCents() {
    return this.facade.snapshot()?.bills.reduce((n, b) => n + b.totalCents, 0) ?? 0;
  }
  participantName(id: string) {
    return (
      this.facade.snapshot()?.participants.find((p) => p.accountId === id)?.displayName ??
      'Participante'
    );
  }
  categoryName(category: BillCategory) {
    return (
      {
        restaurant: 'Restaurante',
        arcade: 'Arcade',
        transport: 'Transporte',
        drinks: 'Bebidas',
        other: 'Otros',
      } as const
    )[category];
  }
  editBill(id: string) {
    if (this.locked()) return;
    const bill = this.facade.snapshot()?.bills.find((b) => b.id === id);
    if (!bill) return;
    this.editingRevision = bill.revision;
    this.includedParticipantIds.set(
      bill.includedParticipantIds ? [...bill.includedParticipantIds] : null,
    );
    this.title.set(bill.title);
    this.amount.set((bill.baseCents / 100).toFixed(2));
    this.category.set(bill.category);
    this.chargeKind.set(bill.charge.kind);
    if (bill.charge.kind !== 'none') {
      if (bill.charge.mode === 'percent') {
        this.chargeMode.set('percent');
        this.chargeValue.set((bill.charge.basisPoints / 100).toFixed(2));
      } else {
        this.chargeMode.set('fixed');
        this.chargeValue.set((bill.charge.fixedCents / 100).toFixed(2));
      }
    } else {
      this.chargeValue.set('');
    }
    this.facade.edit(id);
    this.formOpen.set(true);
  }
  async saveEdit() {
    const id = this.facade.editing();
    if (!id || this.locked() || this.includedParticipantIds()?.length === 0) return;
    const latest = this.facade.snapshot()?.bills.find((bill) => bill.id === id);
    if (!latest || latest.revision !== this.editingRevision) {
      this.facade.error.set('La cuenta cambió en otra sesión. Vuelve a abrir Editar.');
      return;
    }
    try {
      const saved = await this.facade.mutate(
        'update',
        {
          title: this.title(),
          category: this.category(),
          baseCents: parseMoneyCents(this.amount()),
          charge: this.charge,
          includedParticipantIds: this.includedParticipantIds(),
        },
        id,
      );
      if (saved) this.formOpen.set(false);
    } catch {
      this.facade.error.set('Revisa los datos de la cuenta.');
    }
  }
  cancelEdit() {
    if (this.locked()) return;
    this.facade.edit(null);
    this.editingRevision = null;
    this.formOpen.set(false);
  }

  async confirmImpact() {
    const wasEditing = this.facade.editing() !== null;
    const saved = await this.facade.confirmImpact();
    if (saved && !this.facade.editing() && (saved !== 'delete' || wasEditing)) {
      this.formOpen.set(false);
    }
  }

  async deleteBill(id: string) {
    if (this.locked() || !confirm('¿Eliminar esta cuenta?')) return;
    const editingThisBill = this.facade.editing() === id;
    if ((await this.facade.mutate('delete', undefined, id)) && editingThisBill)
      this.formOpen.set(false);
  }
}
