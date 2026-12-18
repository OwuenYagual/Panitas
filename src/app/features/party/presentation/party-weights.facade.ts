import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import { AUTH_PORT } from '../application/party-gateway';
import { PARTY_WEIGHTS_GATEWAY } from '../application/party-weights.gateway';
import { PartyWeightsUseCases } from '../application/party-weights.use-cases';
import {
  ConfirmWeightsInput,
  WeightBlock,
  WeightsError,
  WeightsSnapshot,
} from '../domain/party-weights.model';
import {
  adjustInternalWeight,
  adjustWeight,
  blockKey,
  canonicalBlocks,
  cloneBlocks,
  joinWeights,
  separateWeights,
  validateBlocks,
  validateSnapshot,
} from '../domain/party-weights.rules';
@Injectable()
export class PartyWeightsFacade implements OnDestroy {
  private readonly auth = inject(AUTH_PORT);
  private readonly gateway = inject(PARTY_WEIGHTS_GATEWAY);
  private readonly cases = inject(PartyWeightsUseCases);
  readonly baseSnapshot = signal<WeightsSnapshot | null>(null);
  readonly draftBlocks = signal<WeightBlock[]>([]);
  readonly baseRevision = signal(0);
  readonly status = signal<'loading' | 'ready' | 'submitting' | 'conflict' | 'failed'>('loading');
  readonly connection = signal<'connected' | 'reconnecting' | 'offline'>('connected');
  readonly joinSourceAccountId = signal<string | null>(null);
  readonly error = signal('');
  readonly success = signal('');
  readonly announcement = signal('');
  readonly isHost = computed(
    () => !!this.baseSnapshot() && this.baseSnapshot()?.ownerId === this.auth.currentAccount()?.id,
  );
  readonly dirty = computed(
    () =>
      canonicalBlocks(this.draftBlocks()) !==
      canonicalBlocks(this.baseSnapshot()?.configuration.blocks ?? []),
  );
  readonly canEdit = computed(() => this.isHost() && this.status() === 'ready');
  readonly canConfirm = computed(() => {
    if (!this.canEdit()) return false;
    try {
      validateBlocks(this.draftBlocks(), this.baseSnapshot()!.participants);
      return true;
    } catch {
      return false;
    }
  });
  private pendingRequest: ConfirmWeightsInput | null = null;
  private generation = 0;
  private stop: (() => void) | null = null;
  private partyId = '';
  async open(id: string): Promise<void> {
    this.dispose();
    const generation = this.generation;
    this.partyId = id;
    this.status.set('loading');
    this.error.set('');
    this.success.set('');
    try {
      const snapshot = await this.cases.load(id);
      if (generation !== this.generation) return;
      this.adopt(snapshot);
      this.watch(id, generation);
    } catch (error) {
      if (generation === this.generation) {
        this.error.set(this.message(error));
        this.status.set('failed');
      }
    }
  }
  private watch(id: string, generation: number): void {
    this.stop = this.gateway.observe(id, (event) => {
      if (generation !== this.generation) return;
      if (event.kind === 'snapshot') {
        try {
          this.receive(validateSnapshot(event.snapshot));
        } catch {
          this.error.set('No se pudo cargar el reparto.');
          this.status.set('failed');
        }
      } else if (event.kind === 'connection') this.connection.set(event.state);
      else if (!event.recoverable) {
        this.error.set(new WeightsError(event.code).message);
        this.status.set('failed');
      }
    });
  }
  private adopt(snapshot: WeightsSnapshot): void {
    this.baseSnapshot.set(snapshot);
    this.baseRevision.set(snapshot.configuration.revision);
    this.draftBlocks.set(cloneBlocks(snapshot.configuration.blocks));
    this.pendingRequest = null;
    this.joinSourceAccountId.set(null);
    this.status.set('ready');
    this.error.set('');
  }
  private receive(snapshot: WeightsSnapshot): void {
    if (snapshot.partyId !== this.partyId) return;
    const current = this.baseSnapshot();
    const revision = snapshot.configuration.revision;
    if (current && revision < current.configuration.revision) return;
    const own =
      !!this.pendingRequest &&
      snapshot.configuration.lastRequestId === this.pendingRequest.requestId;
    if (own) {
      this.adopt(snapshot);
      this.success.set('Reparto confirmado');
      return;
    }
    if (current && revision === current.configuration.revision) {
      this.baseSnapshot.set(snapshot);
      return;
    }
    if (this.dirty() || this.status() === 'submitting' || this.status() === 'conflict') {
      this.baseSnapshot.set(snapshot);
      this.status.set('conflict');
      this.joinSourceAccountId.set(null);
      this.error.set('El reparto cambió en otra sesión.');
      this.success.set('');
    } else this.adopt(snapshot);
  }
  private mutate(blocks: WeightBlock[]): void {
    if (!this.canEdit()) return;
    validateBlocks(blocks, this.baseSnapshot()!.participants);
    this.pendingRequest = null;
    this.draftBlocks.set(blocks);
    this.error.set('');
    this.success.set('');
  }
  adjustMember(key: string, accountId: string, delta: 1 | -1): void {
    if (!this.canEdit()) return;
    this.mutate(adjustInternalWeight(this.draftBlocks(), key, accountId, delta));
    this.announcement.set('Reparto interno actualizado');
  }

  adjust(key: string, delta: 1 | -1): void {
    if (!this.canEdit()) return;
    const next = adjustWeight(this.draftBlocks(), key, delta);
    this.mutate(next);
    this.announcement.set(
      'Peso actualizado: ' + (next.find((b) => blockKey(b) === key)?.weight ?? '') + 'x',
    );
  }
  startJoin(id: string): void {
    if (this.canEdit()) {
      this.joinSourceAccountId.set(id);
      this.announcement.set('Elige otra persona');
    }
  }
  cancelJoin(): void {
    this.joinSourceAccountId.set(null);
    this.announcement.set('Unión cancelada');
  }
  join(source: string, target: string): void {
    if (!this.canEdit()) return;
    this.mutate(joinWeights(this.draftBlocks(), source, target));
    this.joinSourceAccountId.set(null);
    this.announcement.set('Par compartido creado, 50/50');
  }
  separate(key: string): void {
    if (!this.canEdit()) return;
    this.mutate(separateWeights(this.draftBlocks(), key));
    this.joinSourceAccountId.set(null);
    this.announcement.set('Par separado');
  }
  async confirm(): Promise<void> {
    if (!this.canConfirm()) return;
    const generation = this.generation;
    const request = this.pendingRequest ?? {
      partyId: this.partyId,
      expectedRevision: this.baseRevision(),
      requestId: crypto.randomUUID(),
      blocks: cloneBlocks(this.draftBlocks()),
    };
    this.pendingRequest = request;
    this.joinSourceAccountId.set(null);
    this.status.set('submitting');
    this.error.set('');
    this.success.set('');
    try {
      const saved = await this.cases.confirm(request);
      if (generation !== this.generation || this.pendingRequest !== request) return;
      const latest = this.baseSnapshot();
      if (latest && latest.configuration.revision > saved.configuration.revision) {
        this.status.set('conflict');
        this.error.set('El reparto cambió en otra sesión.');
        return;
      }
      this.adopt(saved);
      this.success.set('Reparto confirmado');
    } catch (error) {
      if (generation !== this.generation || this.pendingRequest !== request) return;
      if (error instanceof WeightsError && error.code === 'VERSION_CONFLICT') {
        this.status.set('conflict');
      } else if (this.status() !== 'conflict') this.status.set('ready');
      this.error.set(this.message(error));
    }
  }
  async reload(): Promise<void> {
    const generation = this.generation;
    const before = this.status();
    this.status.set('loading');
    try {
      const snapshot = await this.cases.load(this.partyId);
      if (generation !== this.generation) return;
      const current = this.baseSnapshot();
      if (current && snapshot.configuration.revision < current.configuration.revision)
        this.adopt(current);
      else this.adopt(snapshot);
      this.success.set('');
      if (!this.stop) this.watch(this.partyId, generation);
    } catch (error) {
      if (generation === this.generation) {
        this.status.set(before === 'conflict' ? 'conflict' : 'failed');
        this.error.set(this.message(error));
      }
    }
  }
  dispose(): void {
    this.generation++;
    this.stop?.();
    this.stop = null;
    this.pendingRequest = null;
    this.baseSnapshot.set(null);
    this.draftBlocks.set([]);
    this.joinSourceAccountId.set(null);
  }
  ngOnDestroy(): void {
    this.dispose();
  }
  private message(error: unknown): string {
    return error instanceof WeightsError
      ? error.message
      : 'No se pudo completar la acción. Reintenta.';
  }
}
