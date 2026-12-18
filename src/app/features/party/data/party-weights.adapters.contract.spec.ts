import { DemoPartyAdapter } from './demo-party.adapter';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { AuthPort } from '../../../core/auth/auth.port';
import { SupabaseAuthAdapter } from '../../../core/auth/supabase-auth.adapter';
import { PartyWeightsGateway } from '../application/party-weights.gateway';
import { DemoPartyStore, PARTIES_KEY } from './demo-party.store';
import { DemoPartyWeightsAdapter } from './demo-party-weights.adapter';
import { SupabasePartyWeightsAdapter } from './supabase-party-weights.adapter';
import { serialWriter, storedFixture } from '../testing/party-weights.store-fixtures';
import { pairedFixture, personId, partyId } from '../testing/party-weights.fixtures';
import { WeightsError } from '../domain/party-weights.model';

for (const mode of ['demo', 'supabase transport'] as const)
  describe(`weights contract: ${mode}`, () => {
    let gateway: PartyWeightsGateway, store: DemoPartyStore, actor: string | null;
    const stops: (() => void)[] = [];
    beforeEach(async () => {
      localStorage.clear();
      actor = personId(0);
      store = new DemoPartyStore(serialWriter());
      await store.write((p) => {
        p.push(storedFixture());
      });
      const auth = {
        currentAccount: () =>
          actor ? { id: actor, email: 'test@example.test', displayName: 'Alex' } : null,
      } as AuthPort;
      const demo = new DemoPartyWeightsAdapter(auth, store);
      if (mode === 'demo') gateway = demo;
      else {
        vi.stubGlobal(
          'fetch',
          vi.fn(async (url: string, init: RequestInit) => {
            const body = JSON.parse(init.body as string) as Record<string, unknown>;
            try {
              const snapshot = url.endsWith('get_party_weights')
                ? await demo.getSnapshot(body['p_party_id'] as string)
                : await demo.confirm({
                    partyId: body['p_party_id'] as string,
                    requestId: body['p_request_id'] as string,
                    expectedRevision: body['p_expected_revision'] as number,
                    blocks: body['p_blocks'] as never,
                  });
              return new Response(JSON.stringify(snapshot), { status: 200 });
            } catch (error) {
              return new Response(
                JSON.stringify({
                  message: error instanceof WeightsError ? error.code : 'STORAGE_UNAVAILABLE',
                }),
                { status: 400 },
              );
            }
          }),
        );
        gateway = new SupabasePartyWeightsAdapter({
          sessionAccessToken: async () => (actor ? 'token' : null),
        } as unknown as SupabaseAuthAdapter);
      }
    });
    afterEach(() => {
      stops.splice(0).forEach((stop) => stop());
      vi.unstubAllGlobals();
    });
    it('returns only a coherent public snapshot and preserves pairs across reopening', async () => {
      const initial = await gateway.getSnapshot(partyId);
      expect(initial.configuration.revision).toBe(0);
      const command = {
        partyId,
        expectedRevision: 0,
        requestId: crypto.randomUUID(),
        blocks: pairedFixture().configuration.blocks,
      };
      const saved = await gateway.confirm(command);
      expect(saved.configuration).toMatchObject({
        revision: 1,
        blocks: command.blocks,
        confirmedBy: personId(0),
      });
      expect(await gateway.getSnapshot(partyId)).toEqual(saved);
      expect(JSON.stringify(saved)).not.toContain('lastPayloadHash');
    });
    it('makes identical retries idempotent and rejects stale or reused commands', async () => {
      const command = {
        partyId,
        expectedRevision: 0,
        requestId: crypto.randomUUID(),
        blocks: pairedFixture().configuration.blocks,
      };
      const saved = await gateway.confirm(command);
      expect(await gateway.confirm(command)).toEqual(saved);
      await expect(
        gateway.confirm({ ...command, requestId: crypto.randomUUID() }),
      ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
      await expect(
        gateway.confirm({ ...command, blocks: command.blocks.map((b) => ({ ...b, weight: 2 })) }),
      ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    });
    it('enforces membership, owner authorization and session', async () => {
      actor = personId(1);
      expect((await gateway.getSnapshot(partyId)).participants).toHaveLength(3);
      await expect(
        gateway.confirm({
          partyId,
          expectedRevision: 0,
          requestId: crypto.randomUUID(),
          blocks: pairedFixture().configuration.blocks,
        }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      actor = personId(8);
      await expect(gateway.getSnapshot(partyId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      actor = null;
      await expect(gateway.getSnapshot(partyId)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    });
    it('rejects incomplete and corrupt data without deleting stored state', async () => {
      await expect(
        gateway.confirm({
          partyId,
          expectedRevision: 0,
          requestId: crypto.randomUUID(),
          blocks: [],
        }),
      ).rejects.toMatchObject({ code: 'INVALID_CONFIGURATION' });
      localStorage.setItem(PARTIES_KEY, 'corrupt');
      await expect(gateway.getSnapshot(partyId)).rejects.toMatchObject({
        code: 'STORAGE_UNAVAILABLE',
      });
      expect(localStorage.getItem(PARTIES_KEY)).toBe('corrupt');
    });
    it('observes and cleans up snapshots', async () => {
      let deliveries = 0;
      let resolve: () => void = () => undefined;
      const delivered = new Promise<void>((done) => (resolve = done));
      const stop = gateway.observe(partyId, (event) => {
        if (event.kind === 'snapshot') {
          deliveries++;
          resolve();
        }
      });
      stops.push(stop);
      await delivered;
      stop();
      const before = deliveries;
      await gateway.confirm({
        partyId,
        expectedRevision: 0,
        requestId: crypto.randomUUID(),
        blocks: pairedFixture().configuration.blocks,
      });
      await new Promise((done) => setTimeout(done, 30));
      expect(deliveries).toBe(before);
    });
  });

describe('demo concurrency and compatibility', () => {
  beforeEach(() => localStorage.clear());
  it('allows exactly one of two different commands at the same revision', async () => {
    const store = new DemoPartyStore(serialWriter());
    await store.write((rows) => {
      rows.push(storedFixture());
    });
    const auth = { currentAccount: () => ({ id: personId(0) }) } as AuthPort;
    const a = new DemoPartyWeightsAdapter(auth, store),
      b = new DemoPartyWeightsAdapter(auth, store);
    const results = await Promise.allSettled(
      [a, b].map((g) =>
        g.confirm({
          partyId,
          expectedRevision: 0,
          requestId: crypto.randomUUID(),
          blocks: pairedFixture().configuration.blocks,
        }),
      ),
    );
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect((await a.getSnapshot(partyId)).configuration.revision).toBe(1);
  });
  it('initializes an old closed party once and never exposes metadata in summaries', async () => {
    const store = new DemoPartyStore(serialWriter());
    const p = storedFixture();
    delete p.weights;
    await store.write((rows) => {
      rows.push(p);
    });
    const adapter = new DemoPartyWeightsAdapter(
      { currentAccount: () => ({ id: personId(0) }) } as AuthPort,
      store,
    );
    const first = await adapter.getSnapshot(partyId);
    expect(first.configuration.revision).toBe(0);
    expect(await adapter.getSnapshot(partyId)).toEqual(first);
    await adapter.confirm({
      partyId,
      expectedRevision: 0,
      requestId: crypto.randomUUID(),
      blocks: first.configuration.blocks,
    });
    const summaries = await new DemoPartyAdapter(store).listMine(personId(0));
    expect(summaries[0]).not.toHaveProperty('weights');
    expect(summaries[0]).not.toHaveProperty('lastPayloadHash');
  });
});
