import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SupabaseAuthAdapter } from '../../../core/auth/supabase-auth.adapter';
import { settlementBills, settlementPeople } from '../testing/party-settlement.fixtures';
import { projectSettlement } from '../domain/party-settlement.rules';
import { SupabasePartySettlementAdapter } from './supabase-party-settlement.adapter';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), channel: vi.fn(), removeChannel: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => mocks }));

describe('contrato Supabase de liquidación', () => {
  const view = {
    party: { id: 'party-1', name: 'Cena', ownerId: 'host', currencyCode: 'USD', createdAt: '2026-12-17', phase: 'WEIGHT_CONFIGURATION' },
    revision: '9007199254740993', billsRevision: '2', bills: settlementBills, pairs: [], coverages: [],
    ...projectSettlement('host', settlementPeople, settlementBills, {}, []),
  };
  let adapter: SupabasePartySettlementAdapter;
  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({ providers: [
      { provide: SupabaseAuthAdapter, useValue: { sessionAccessToken: async () => 'test-session' } },
    ] });
    adapter = TestBed.inject(SupabasePartySettlementAdapter);
  });
  it('lee datos exactos y conserva la revisión en el comando', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: view, error: null }).mockResolvedValueOnce({ data: {}, error: null });
    expect(await adapter.read('party-1')).toEqual(view);
    await adapter.command({ partyId: 'party-1', requestId: 'request', expectedRevision: view.revision,
      action: { kind: 'offer', scope: 'party', target: [] } });
    expect(mocks.rpc).toHaveBeenLastCalledWith('offer_party_coverage', {
      p_party_id: 'party-1', p_request_id: 'request', p_expected_revision: '9007199254740993',
      p_scope: 'party', p_target: [],
    });
  });
  it('rechaza representación monetaria numérica y conserva errores de permiso', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { ...view, totalCents: 1301 }, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'FORBIDDEN' } });
    await expect(adapter.read('party-1')).rejects.toThrow('INVALID_RESPONSE');
    await expect(adapter.read('party-1')).rejects.toThrow('FORBIDDEN');
  });
  it('relee al conectar y al recibir eventos, y libera el canal', async () => {
    const refresh = vi.fn();
    const connection = vi.fn();
    const channel = { on: vi.fn(), subscribe: vi.fn() };
    mocks.channel.mockReturnValue(channel);
    const stop = adapter.observe('party-1', refresh, connection);
    try {
      await vi.waitFor(() => expect(channel.subscribe).toHaveBeenCalledTimes(1));
      expect(channel.on.mock.calls.map(call => call[1].table)).toEqual(['party_settlement_state', 'party_settlement_notices']);
      const status = channel.subscribe.mock.calls[0][0];
      status('CHANNEL_ERROR');
      status('SUBSCRIBED');
      channel.on.mock.calls[0][2]();
      expect(connection.mock.calls).toEqual([[false], [true]]);
      expect(refresh).toHaveBeenCalledTimes(3);
    } finally {
      stop();
    }
    await vi.waitFor(() => expect(mocks.removeChannel).toHaveBeenCalledWith(channel));
  });
});
