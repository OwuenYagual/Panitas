import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { ConfirmWeightsInput } from '../domain/party-weights.model';
import { AUTH_PORT } from './party-gateway';
import { PARTY_WEIGHTS_GATEWAY } from './party-weights.gateway';
import { PartyWeightsUseCases } from './party-weights.use-cases';
import { weightsFixture, personId, partyId } from '../testing/party-weights.fixtures';
describe('weights use cases', () => {
  let actor: string | null;
  const getSnapshot = vi.fn(async () => weightsFixture());
  const confirm = vi.fn(async (input: ConfirmWeightsInput) => {
    const s = weightsFixture(3, 1);
    s.configuration.lastRequestId = input.requestId;
    return s;
  });
  beforeEach(() => {
    actor = personId(0);
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        { provide: AUTH_PORT, useValue: { currentAccount: () => (actor ? { id: actor } : null) } },
        { provide: PARTY_WEIGHTS_GATEWAY, useValue: { getSnapshot, confirm } },
      ],
    });
  });
  it('validates owner and forwards the same request on retry', async () => {
    const u = TestBed.inject(PartyWeightsUseCases);
    const input = {
      partyId,
      expectedRevision: 0,
      requestId: crypto.randomUUID(),
      blocks: weightsFixture().configuration.blocks,
    };
    await u.confirm(input);
    await u.confirm(input);
    expect(confirm).toHaveBeenNthCalledWith(2, input);
  });
  it('rejects guests, missing sessions and incomplete blocks before write', async () => {
    const u = TestBed.inject(PartyWeightsUseCases);
    const input = {
      partyId,
      expectedRevision: 0,
      requestId: crypto.randomUUID(),
      blocks: weightsFixture().configuration.blocks,
    };
    actor = personId(1);
    await expect(u.confirm(input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    actor = null;
    await expect(u.load(partyId)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    actor = personId(0);
    await expect(u.confirm({ ...input, blocks: [] })).rejects.toMatchObject({
      code: 'INVALID_CONFIGURATION',
    });
    expect(confirm).not.toHaveBeenCalled();
  });
});
