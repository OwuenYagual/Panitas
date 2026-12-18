import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { AUTH_PORT } from '../application/party-gateway';
import { PARTY_WEIGHTS_GATEWAY } from '../application/party-weights.gateway';
import { PartyWeightsFacade } from './party-weights.facade';
import { weightsFixture, personId, partyId } from '../testing/party-weights.fixtures';
import { WeightsError, WeightsEvent, ConfirmWeightsInput } from '../domain/party-weights.model';
import { blockKey } from '../domain/party-weights.rules';

describe('weights facade', () => {
  let facade: PartyWeightsFacade, emit: (e: WeightsEvent) => void;
  const getSnapshot = vi.fn(async () => weightsFixture());
  const confirm = vi.fn(async (input: ConfirmWeightsInput) => {
    const s = weightsFixture(3, input.expectedRevision + 1);
    s.configuration.blocks = [...input.blocks];
    s.configuration.lastRequestId = input.requestId;
    return s;
  });
  const stop = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    getSnapshot.mockImplementation(async () => weightsFixture());
    confirm.mockImplementation(async (input) => {
      const s = weightsFixture(3, input.expectedRevision + 1);
      s.configuration.blocks = [...input.blocks];
      s.configuration.lastRequestId = input.requestId;
      return s;
    });
    TestBed.configureTestingModule({
      providers: [
        PartyWeightsFacade,
        { provide: AUTH_PORT, useValue: { currentAccount: () => ({ id: personId(0) }) } },
        {
          provide: PARTY_WEIGHTS_GATEWAY,
          useValue: {
            getSnapshot,
            confirm,
            observe: (_id: string, listener: typeof emit) => {
              emit = listener;
              return stop;
            },
          },
        },
      ],
    });
    facade = TestBed.inject(PartyWeightsFacade);
  });
  it('confirms unchanged equal parts once and ignores double clicks', async () => {
    await facade.open(partyId);
    let resolve!: (v: ReturnType<typeof weightsFixture>) => void;
    confirm.mockImplementationOnce(
      (input) =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const pending = facade.confirm();
    await Promise.resolve();
    await Promise.resolve();
    await facade.confirm();
    expect(confirm).toHaveBeenCalledTimes(1);
    const command = confirm.mock.calls[0][0];
    const saved = weightsFixture(3, 1);
    saved.configuration.lastRequestId = command.requestId;
    resolve(saved);
    await pending;
    expect(facade.success()).toBe('Reparto confirmado');
    expect(facade.dirty()).toBe(false);
  });
  it('keeps draft on failure, reuses id for retry and discards it on edit', async () => {
    await facade.open(partyId);
    facade.adjust(blockKey(facade.draftBlocks()[0]), 1);
    confirm.mockRejectedValueOnce(new WeightsError('STORAGE_UNAVAILABLE'));
    await facade.confirm();
    expect(facade.draftBlocks()[0].weight).toBe(2);
    expect(facade.success()).toBe('');
    const id = confirm.mock.calls[0][0].requestId;
    await facade.confirm();
    expect(confirm.mock.calls[1][0].requestId).toBe(id);
    facade.adjust(blockKey(facade.draftBlocks()[0]), 1);
    await facade.confirm();
    expect(confirm.mock.calls[2][0].requestId).not.toBe(id);
  });
  it('preserves dirty draft on newer remote state until explicit reload', async () => {
    await facade.open(partyId);
    facade.adjust(blockKey(facade.draftBlocks()[0]), 1);
    const newer = weightsFixture(3, 1);
    emit({ kind: 'snapshot', snapshot: newer });
    expect(facade.status()).toBe('conflict');
    expect(facade.draftBlocks()[0].weight).toBe(2);
    emit({ kind: 'snapshot', snapshot: weightsFixture() });
    expect(facade.baseSnapshot()?.configuration.revision).toBe(1);
    getSnapshot.mockResolvedValueOnce(newer);
    await facade.reload();
    expect(facade.draftBlocks()[0].weight).toBe(1);
    expect(facade.status()).toBe('ready');
  });
  it('recognizes own event before response and ignores stale completion', async () => {
    await facade.open(partyId);
    let reject!: (error: Error) => void;
    confirm.mockImplementationOnce(
      (input) =>
        new Promise((_resolve, fail) => {
          reject = fail;
          const s = weightsFixture(3, 1);
          s.configuration.lastRequestId = input.requestId;
          queueMicrotask(() => emit({ kind: 'snapshot', snapshot: s }));
        }),
    );
    const pending = facade.confirm();
    await new Promise((done) => setTimeout(done, 0));
    expect(facade.success()).toBe('Reparto confirmado');
    reject(new WeightsError('STORAGE_UNAVAILABLE'));
    await pending;
    expect(facade.success()).toBe('Reparto confirmado');
    expect(facade.error()).toBe('');
  });
  it('starts observation after retrying a failed initial load', async () => {
    getSnapshot.mockRejectedValueOnce(new WeightsError('STORAGE_UNAVAILABLE'));
    await facade.open(partyId);
    expect(facade.status()).toBe('failed');
    await facade.reload();
    expect(facade.status()).toBe('ready');
    emit({ kind: 'snapshot', snapshot: weightsFixture(3, 1) });
    expect(facade.baseSnapshot()?.configuration.revision).toBe(1);
  });
  it('blocks confirmation when an observed snapshot cannot be validated', async () => {
    await facade.open(partyId);
    emit({ kind: 'error', code: 'INVALID_CONFIGURATION', recoverable: false });
    expect(facade.status()).toBe('failed');
    expect(facade.canConfirm()).toBe(false);
    expect(facade.draftBlocks()).toHaveLength(3);
    await facade.reload();
    expect(facade.canConfirm()).toBe(true);
  });
  it('never applies callbacks from a disposed party', async () => {
    await facade.open(partyId);
    facade.dispose();
    emit({ kind: 'snapshot', snapshot: weightsFixture(3, 1) });
    expect(stop).toHaveBeenCalled();
    expect(facade.baseSnapshot()).toBeNull();
  });
});
