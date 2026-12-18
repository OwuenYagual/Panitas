import { Injectable, inject, signal } from '@angular/core';
import { AUTH_PORT } from '../application/party-gateway';
import { PartyBillsUseCases } from '../application/party-bills.use-cases';
import {
  BillDraft,
  BillImpact,
  BillImpactRequired,
  BillMutation,
  BillsSnapshot,
} from '../domain/party-bills.model';
@Injectable()
export class PartyBillsFacade {
  private readonly auth = inject(AUTH_PORT);
  private readonly cases = inject(PartyBillsUseCases);
  private stop: (() => void) | null = null;
  private generation = 0;
  private seen = new Set<string>();
  private pending: BillMutation | null = null;
  readonly impact = signal<BillImpact | null>(null);
  readonly snapshot = signal<BillsSnapshot | null>(null);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly toast = signal('');
  readonly isHost = signal(false);
  readonly editing = signal<string | null>(null);
  readonly noticesOpen = signal(false);
  readonly conflict = signal(false);
  async open(id: string) {
    this.stop?.();
    const g = ++this.generation;
    try {
      const s = await this.cases.load(id);
      if (g !== this.generation) return;
      this.adopt(s);
      this.stop = this.cases.observe(id, (e) => {
        if (g !== this.generation || e.kind !== 'snapshot') return;
        const old = this.snapshot();
        if (old && e.snapshot.billsRevision < old.billsRevision) return;
        if (this.busy() && old && e.snapshot.billsRevision > old.billsRevision) {
          this.snapshot.set(e.snapshot);
          this.conflict.set(true);
          this.error.set('La cuenta cambió en otra sesión. Recarga antes de guardar.');
          return;
        }
        this.snapshot.set(e.snapshot);
        for (const n of e.snapshot.notices) {
          if (!this.seen.has(n.id)) {
            this.seen.add(n.id);
            if (old && n.billsRevision > old.billsRevision)
              this.toast.set(
                n.changeKind === 'deleted'
                  ? n.billTitle + ' eliminada · Nuevo total ' + (n.newBalanceCents / 100).toFixed(2)
                  : n.billTitle +
                      ' · Te toca ' +
                      (n.newShareCents / 100).toFixed(2) +
                      ' · Total ' +
                      (n.newBalanceCents / 100).toFixed(2),
              );
          }
        }
      });
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudo cargar la salida.');
    }
  }
  private adopt(s: BillsSnapshot) {
    this.snapshot.set(s);
    this.isHost.set(s.ownerId === this.auth.currentAccount()?.id);
    this.conflict.set(false);
    this.pending = null;
    this.impact.set(null);
    this.error.set('');
  }
  async mutate(kind: 'create' | 'update' | 'delete', draft?: BillDraft, billId?: string) {
    const s = this.snapshot();
    if (!s || !this.isHost() || this.busy() || this.conflict() || this.impact()) return;
    let input: BillMutation;
    if (kind === 'create' && draft)
      input = {
        partyId: s.partyId,
        requestId: crypto.randomUUID(),
        expectedBillsRevision: s.billsRevision,
        kind,
        draft,
      };
    else if (kind === 'update' && draft && billId)
      input = {
        partyId: s.partyId,
        requestId: crypto.randomUUID(),
        expectedBillsRevision: s.billsRevision,
        kind,
        billId,
        draft,
      };
    else if (kind === 'delete' && billId)
      input = {
        partyId: s.partyId,
        requestId: crypto.randomUUID(),
        expectedBillsRevision: s.billsRevision,
        kind,
        billId,
      };
    else return;
    this.pending = input;
    return this.sendPending();
  }
  async confirmImpact() {
    const impact = this.impact();
    if (!impact || !this.pending || this.busy()) return;
    this.pending = { ...this.pending, impactToken: impact.impactToken };
    this.impact.set(null);
    return this.sendPending();
  }
  cancelImpact() {
    this.impact.set(null);
    this.pending = null;
    this.error.set('');
  }
  async retry() {
    if (!this.pending || this.busy()) return;
    return this.sendPending();
  }
  private async sendPending(): Promise<BillMutation['kind'] | undefined> {
    const input = this.pending;
    if (!input) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const r = await this.cases.mutate(input);
      this.adopt(r.snapshot);
      if (input.kind !== 'create' && this.editing() === input.billId) this.editing.set(null);
      return input.kind;
    } catch (e) {
      if (e instanceof BillImpactRequired) {
        this.impact.set(e.impact);
        return;
      }
      this.error.set(e instanceof Error ? e.message : 'No se pudo guardar.');
      return undefined;
    } finally {
      this.busy.set(false);
    }
  }
  async reload() {
    const s = this.snapshot();
    if (!s) return;
    this.busy.set(true);
    try {
      this.adopt(await this.cases.load(s.partyId));
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudo actualizar.');
    } finally {
      this.busy.set(false);
    }
  }
  participantName(id: string) {
    return this.snapshot()?.participants.find((p) => p.accountId === id)?.displayName ?? '';
  }
  edit(id: string | null) {
    this.editing.set(id);
    this.error.set('');
    this.conflict.set(false);
  }
  async toggleNotices() {
    this.noticesOpen.update((v) => !v);
    if (this.noticesOpen()) await this.markRead();
  }
  async markRead() {
    const s = this.snapshot();
    if (!s) return;
    const ids = s.notices.filter((n) => !n.readAt).map((n) => n.id);
    if (ids.length) this.snapshot.set(await this.cases.markRead(s.partyId, ids));
  }
  dismissToast() {
    this.toast.set('');
  }
  dispose() {
    this.generation++;
    this.stop?.();
    this.stop = null;
    this.pending = null;
  }
}
