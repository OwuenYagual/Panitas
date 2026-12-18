import { Injectable, inject, signal } from '@angular/core';
import {
  PARTY_SETTLEMENT_GATEWAY,
  SettlementCommand,
} from '../application/party-settlement.gateway';
import {
  SettlementAction,
  SettlementNotice,
  SettlementSnapshot,
} from '../domain/party-settlement.model';
import { observeSettlementSnapshots } from '../data/observe-settlement-snapshots';

const errors: Record<string, string> = {
  VERSION_CONFLICT: 'La liquidación cambió. Revisa los datos.',
  PARTY_FINALIZED: 'Salida finalizada.',
  FORBIDDEN: 'Acción sin permiso.',
  PAYMENT_LOCKED: 'Hay un pago declarado o confirmado.',
  INVALID_SCOPE: 'Sin cuotas disponibles.',
  COVERAGE_CONFLICT: 'Una cuota ya está cubierta.',
  COVERAGE_EXPIRED: 'La oferta caducó.',
  INVALID_TRANSITION: 'Acción no disponible.',
};
@Injectable()
export class PartySettlementFacade {
  private readonly gateway = inject(PARTY_SETTLEMENT_GATEWAY);
  private stop?: () => void;
  private refresh?: () => Promise<void>;
  private pending?: SettlementCommand;
  private seen = new Set<string>();
  readonly detail = signal<SettlementSnapshot | null>(null);
  readonly notices = signal<SettlementNotice[]>([]);
  readonly latest = signal<SettlementNotice | null>(null);
  readonly connected = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly retryAvailable = signal(false);

  open(id: string) {
    this.dispose();
    this.detail.set(null);
    this.notices.set([]);
    this.latest.set(null);
    this.error.set('');
    this.seen.clear();
    const reader = observeSettlementSnapshots(
      () => Promise.all([this.gateway.read(id), this.gateway.notices(id)]),
      ([detail, notices]) => {
        if (BigInt(detail.revision) < BigInt(this.detail()?.revision ?? '0')) return;
        this.detail.set(detail);
        const fresh = notices.find((n) => !n.readAt && !this.seen.has(n.id));
        for (const n of notices) this.seen.add(n.id);
        if (fresh) this.latest.set(fresh);
        this.notices.set(notices);
      },
      (error) => this.report(error),
    );
    this.refresh = reader.refresh;
    const off = this.gateway.observe(id, reader.refresh, (state) => this.connected.set(state));
    this.stop = () => {
      reader.stop();
      off();
    };
  }

  async act(action: SettlementAction) {
    const view = this.detail();
    if (!view || this.busy() || !this.connected()) return;
    this.pending = {
      partyId: view.party.id,
      requestId: crypto.randomUUID(),
      expectedRevision: view.revision,
      action,
    };
    await this.retry();
  }
  async retry() {
    if (!this.pending || this.busy() || !this.connected()) return;
    const input = this.pending;
    this.busy.set(true);
    this.error.set('');
    this.retryAvailable.set(false);
    try {
      await this.gateway.command(input);
      this.pending = undefined;
      await this.refresh?.();
    } catch (error) {
      this.report(error);
      if (error instanceof Error && Object.hasOwn(errors, error.message)) {
        this.pending = undefined;
        await this.refresh?.();
      } else this.retryAvailable.set(true);
    } finally {
      this.busy.set(false);
    }
  }
  async mark(id: string) {
    const view = this.detail();
    if (!view) return;
    try {
      await this.gateway.markRead(view.party.id, id);
      await this.refresh?.();
    } catch (e) {
      this.report(e);
    }
  }
  dispose() {
    this.stop?.();
    this.stop = undefined;
    this.refresh = undefined;
    this.pending = undefined;
    this.retryAvailable.set(false);
    this.connected.set(false);
  }
  private report(error: unknown) {
    this.error.set(
      error instanceof Error
        ? (errors[error.message] ?? 'No se pudo completar la operación.')
        : 'No se pudo completar la operación.',
    );
  }
}
