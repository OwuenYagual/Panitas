import { Injectable, inject } from '@angular/core';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { environment } from '../../../../environments/environment';
import { SupabaseAuthAdapter } from '../../../core/auth/supabase-auth.adapter';
import { PartySettlementGateway, SettlementCommand } from '../application/party-settlement.gateway';
import { SettlementNotice, SettlementSnapshot } from '../domain/party-settlement.model';

@Injectable({ providedIn: 'root' })
export class SupabasePartySettlementAdapter implements PartySettlementGateway {
  private readonly auth = inject(SupabaseAuthAdapter);
  private readonly client = import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(environment.supabaseUrl, environment.supabaseAnonKey, {
      accessToken: () => this.auth.sessionAccessToken(),
    }),
  );

  async read(id: string): Promise<SettlementSnapshot> {
    const data = await this.rpc<SettlementSnapshot>('get_party_settlement', { p_party_id: id });
    const cents = [
      data.revision,
      data.billsRevision,
      data.totalCents,
      data.receivableCents,
      ...data.participants.flatMap((p) => [p.originalCents, p.assignedCents, p.dueCents]),
      ...data.bills.flatMap((b) => [b.totalCents, ...Object.values(b.allocations)]),
      ...data.coverages.flatMap((c) => c.lines.map((l) => l.cents)),
    ];
    if (data.party.id !== id || cents.some((x) => typeof x !== 'string' || !/^\d+$/.test(x)))
      throw new Error('INVALID_RESPONSE');
    return data;
  }

  notices(id: string) {
    return this.rpc<SettlementNotice[]>('list_settlement_notices', { p_party_id: id });
  }

  async markRead(id: string, notice: string) {
    await this.rpc('read_settlement_notice', { p_party_id: id, p_notice_id: notice });
  }

  async command(input: SettlementCommand) {
    const params = {
      p_party_id: input.partyId,
      p_request_id: input.requestId,
      p_expected_revision: input.expectedRevision,
    };
    const a = input.action;
    if (a.kind === 'payment') {
      await this.rpc('set_party_payment', {
        ...params,
        p_account_id: a.accountId,
        p_action: a.action,
      });
    } else if (a.kind === 'offer') {
      await this.rpc('offer_party_coverage', { ...params, p_scope: a.scope, p_target: a.target });
    } else if (a.kind === 'decision') {
      await this.rpc('decide_party_coverage', {
        ...params,
        p_coverage_id: a.coverageId,
        p_action: a.action,
        p_capacity: a.asHost ? 'host' : a.action === 'cancel' ? 'payer' : 'beneficiary',
      });
    } else {
      await this.rpc('finalize_party', params);
    }
  }

  observe(id: string, refresh: () => void, connection: (state: boolean) => void) {
    let stopped = false;
    let channel: RealtimeChannel | undefined;
    void this.client
      .then((client) => {
        if (stopped) return;
        channel = client.channel('settlement:' + id + ':' + crypto.randomUUID());
        channel.on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'party_settlement_state',
            filter: 'party_id=eq.' + id,
          },
          refresh,
        );
        channel.on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'party_settlement_notices',
            filter: 'party_id=eq.' + id,
          },
          refresh,
        );
        channel.subscribe((status) => {
          if (stopped) return;
          connection(status === 'SUBSCRIBED');
          if (status === 'SUBSCRIBED') refresh();
        });
      })
      .catch(() => {
        if (!stopped) connection(false);
      });
    const timer = window.setInterval(refresh, 2000);
    refresh();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      const active = channel;
      if (active) void this.client.then((client) => client.removeChannel(active));
    };
  }

  private async rpc<T>(name: string, params: Record<string, unknown>): Promise<T> {
    const token = await this.auth.sessionAccessToken();
    if (!token) throw new Error('UNAUTHENTICATED');
    const client = await this.client;
    const { data, error } = await client.rpc(name, params);
    if (error) throw new Error(error.message);
    return data as T;
  }
}
