import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SupabaseAuthAdapter } from '../../../core/auth/supabase-auth.adapter';
import { AUTH_PORT } from '../application/party-gateway';
import { partyId, personId, weightsFixture } from '../testing/party-weights.fixtures';
import { serialWriter, storedFixture } from '../testing/party-weights.store-fixtures';
import { DEMO_PARTY_WRITER, PARTIES_KEY } from './demo-party.store';
import { DemoPartyBillsAdapter } from './demo-party-bills.adapter';
import { SupabasePartyBillsAdapter } from './supabase-party-bills.adapter';

const create = {
  kind: 'create',
  partyId,
  requestId: crypto.randomUUID(),
  expectedBillsRevision: 0,
  draft: {
    title: 'Cena',
    category: 'restaurant',
    baseCents: 1000,
    charge: { kind: 'tip', mode: 'percent', basisPoints: 1000 },
  },
} as const;
describe('DemoPartyBillsAdapter', () => {
  let actor: string;
  let api: DemoPartyBillsAdapter;
  beforeEach(() => {
    actor = personId(0);
    TestBed.configureTestingModule({
      providers: [
        { provide: AUTH_PORT, useValue: { currentAccount: () => ({ id: actor }) } },
        { provide: DEMO_PARTY_WRITER, useValue: serialWriter() },
      ],
    });
    api = TestBed.inject(DemoPartyBillsAdapter);
    localStorage.setItem(
      PARTIES_KEY,
      JSON.stringify([{ ...storedFixture(), weights: weightsFixture(3, 1).configuration }]),
    );
  });
  afterEach(() => localStorage.removeItem(PARTIES_KEY));
  it('requires confirmed weights', async () => {
    localStorage.setItem(PARTIES_KEY, JSON.stringify([storedFixture()]));
    await expect(api.mutate(create)).rejects.toMatchObject({ code: 'WEIGHTS_UNCONFIRMED' });
  });
  it('replays against the current snapshot without duplicating bills or notices', async () => {
    await api.mutate(create);
    const second = await api.mutate({
      ...create,
      requestId: crypto.randomUUID(),
      expectedBillsRevision: 1,
    });
    expect(second.snapshot.balances.map((x) => x.amountCents)).toEqual([734, 734, 732]);
    expect(second.snapshot.unreadCount).toBe(2);
    await expect(api.mutate(create)).resolves.toEqual({ ...second, replay: true });
    await expect(
      api.mutate({ ...create, draft: { ...create.draft, title: 'Otra' } }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
  });
  it('only commits one writer per revision', async () => {
    const results = await Promise.allSettled([
      api.mutate(create),
      api.mutate({ ...create, requestId: crypto.randomUUID() }),
    ]);
    expect(results).toMatchObject([
      { status: 'fulfilled' },
      { status: 'rejected', reason: { code: 'VERSION_CONFLICT' } },
    ]);
    expect((await api.getSnapshot(partyId)).bills).toHaveLength(1);
  });
  it('replaces allocations and removes deleted bills from balances', async () => {
    const billId = (await api.mutate(create)).snapshot.bills[0].id;
    const edit = await api.mutate({
      ...create,
      billId,
      kind: 'update',
      expectedBillsRevision: 1,
      requestId: crypto.randomUUID(),
      draft: { ...create.draft, baseCents: 1200, charge: { kind: 'none' } },
    });
    expect(edit.snapshot.bills).toMatchObject([{ id: billId, revision: 2, totalCents: 1200 }]);
    expect(edit.snapshot.balances.map((x) => x.amountCents)).toEqual([400, 400, 400]);
    await api.mutate({
      partyId,
      billId,
      kind: 'delete',
      expectedBillsRevision: 2,
      requestId: crypto.randomUUID(),
    });
    actor = personId(1);
    const s = await api.getSnapshot(partyId);
    expect(s.bills).toEqual([]);
    expect(s.balances.map((x) => x.amountCents)).toEqual([0, 0, 0]);
    expect(s.notices.map((n) => [n.changeKind, n.newBalanceCents])).toEqual([
      ['created', 367],
      ['updated', 400],
      ['deleted', 0],
    ]);
  });
  it('notifies only included people and sends zero when editing removes someone', async () => {
    const limited = {
      ...create,
      draft: { ...create.draft, includedParticipantIds: [personId(0), personId(1)] },
    };
    const initial = (await api.mutate(limited)).snapshot;
    const billId = initial.bills[0].id;
    actor = personId(2);
    expect((await api.getSnapshot(partyId)).notices).toEqual([]);
    actor = personId(0);
    const update = {
      ...create,
      kind: 'update' as const,
      billId,
      requestId: crypto.randomUUID(),
      expectedBillsRevision: 1,
    };
    const legacy = (await api.mutate(update)).snapshot;
    expect(legacy.bills[0].includedParticipantIds).toEqual(limited.draft.includedParticipantIds);
    const edited = (
      await api.mutate({
        ...update,
        requestId: crypto.randomUUID(),
        expectedBillsRevision: 2,
        draft: { ...create.draft, includedParticipantIds: [personId(0)] },
      })
    ).snapshot;
    expect(edited.balances.map((row) => row.amountCents)).toEqual([1100, 0, 0]);
    actor = personId(1);
    expect((await api.getSnapshot(partyId)).notices.at(-1)).toMatchObject({
      changeKind: 'updated',
      previousShareCents: 550,
      newShareCents: 0,
      newBalanceCents: 0,
    });
    actor = personId(0);
    await api.mutate({
      partyId,
      billId,
      kind: 'delete',
      expectedBillsRevision: 3,
      requestId: crypto.randomUUID(),
    });
    actor = personId(1);
    expect((await api.getSnapshot(partyId)).notices).toHaveLength(3);
    actor = personId(2);
    expect((await api.getSnapshot(partyId)).notices).toEqual([]);
  });
  it('isolates notices and rejects guest writes and outsider reads', async () => {
    const host = (await api.mutate(create)).snapshot;
    actor = personId(1);
    await expect(api.mutate(create)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const guest = await api.markNoticesRead(partyId, [host.notices[0].id]);
    expect(guest.unreadCount).toBe(1);
    expect(guest.notices).toMatchObject([{ recipientId: actor, newShareCents: 367 }]);
    expect((await api.markNoticesRead(partyId, [guest.notices[0].id])).unreadCount).toBe(0);
    actor = personId(0);
    expect((await api.getSnapshot(partyId)).unreadCount).toBe(1);
    actor = personId(4);
    await expect(api.getSnapshot(partyId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
describe('SupabasePartyBillsAdapter RPC', () => {
  const api = new SupabasePartyBillsAdapter({
    sessionAccessToken: async () => 'test',
  } as SupabaseAuthAdapter);
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it('forwards the revision and request ID and returns the replay snapshot', async () => {
    const result = { snapshot: { partyId, billsRevision: 2 }, replay: true };
    const fetchMock = vi.fn().mockResolvedValue(Response.json(result));
    vi.stubGlobal('fetch', fetchMock);
    await expect(api.mutate(create)).resolves.toEqual(result);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toMatch(/mutate_party_bill$/);
    expect(JSON.parse(options.body)).toEqual({
      p_party_id: partyId,
      p_request_id: create.requestId,
      p_expected_bills_revision: 0,
      p_kind: 'create',
      p_bill_id: null,
      p_draft: create.draft,
    });
  });
  it.each(['VERSION_CONFLICT', 'FORBIDDEN', 'INVALID_REQUEST'])('preserves %s', async (code) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(Response.json({ message: code }, { status: 400 })),
    );
    await expect(api.mutate(create)).rejects.toMatchObject({ code });
  });
});
