import { Injectable } from '@angular/core';
import { SupabaseAuthAdapter } from '../../../core/auth/supabase-auth.adapter';
import { environment } from '../../../../environments/environment';
import { PartyWeightsGateway } from '../application/party-weights.gateway';
import {
  ConfirmWeightsInput,
  WEIGHTS_ERRORS,
  WeightsError,
  WeightsErrorCode,
  WeightsEvent,
  WeightsSnapshot,
} from '../domain/party-weights.model';
import { validateCommand, validateSnapshot } from '../domain/party-weights.rules';
import { observeWeightSnapshots } from './observe-weight-snapshots';
@Injectable({ providedIn: 'root' })
export class SupabasePartyWeightsAdapter implements PartyWeightsGateway {
  constructor(private readonly auth: SupabaseAuthAdapter) {}
  getSnapshot(partyId: string): Promise<WeightsSnapshot> {
    return this.rpc('get_party_weights', { p_party_id: partyId });
  }
  confirm(input: ConfirmWeightsInput): Promise<WeightsSnapshot> {
    validateCommand(input);
    return this.rpc('confirm_party_weights', {
      p_party_id: input.partyId,
      p_expected_revision: input.expectedRevision,
      p_request_id: input.requestId,
      p_blocks: input.blocks,
    });
  }
  private async rpc(name: string, body: unknown): Promise<WeightsSnapshot> {
    try {
      const token = await this.auth.sessionAccessToken();
      if (!token) throw new WeightsError('UNAUTHENTICATED');
      const response = await fetch(`${environment.supabaseUrl}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: {
          apikey: environment.supabaseAnonKey,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      const raw: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          raw && typeof raw === 'object' && 'message' in raw ? String(raw.message) : '';
        const code = Object.keys(WEIGHTS_ERRORS).find((code) => message === code) as
          WeightsErrorCode | undefined;
        throw new WeightsError(
          code ??
            (response.status === 401
              ? 'UNAUTHENTICATED'
              : response.status === 403
                ? 'FORBIDDEN'
                : 'STORAGE_UNAVAILABLE'),
        );
      }
      return validateSnapshot(raw);
    } catch (error) {
      if (error instanceof WeightsError) throw error;
      throw new WeightsError('STORAGE_UNAVAILABLE');
    }
  }
  observe(id: string, listener: (e: WeightsEvent) => void): () => void {
    return observeWeightSnapshots(
      () => this.getSnapshot(id),
      listener,
      (refresh) => this.subscribe(id, refresh),
    );
  }
  private subscribe(id: string, refresh: () => void): () => void {
    let stopped = false,
      socket: WebSocket | null = null,
      retry = 0,
      heartbeat = 0;
    const connect = async () => {
      try {
        const token = await this.auth.sessionAccessToken();
        if (stopped) return;
        if (!token) {
          retry = window.setTimeout(() => void connect(), 2000);
          return;
        }
        const url = new URL(
          '/realtime/v1/websocket',
          environment.supabaseUrl.replace(/^http/, 'ws'),
        );
        url.searchParams.set('apikey', environment.supabaseAnonKey);
        url.searchParams.set('vsn', '1.0.0');
        const ws = new WebSocket(url);
        socket = ws;
        ws.addEventListener('open', () => {
          if (stopped) {
            ws.close();
            return;
          }
          ws.send(
            JSON.stringify({
              topic: `realtime:party:${id}`,
              event: 'phx_join',
              ref: '1',
              payload: {
                access_token: token,
                config: {
                  private: true,
                  broadcast: { self: false },
                  presence: { key: '' },
                  postgres_changes: [
                    {
                      event: '*',
                      schema: 'public',
                      table: 'party_weight_configurations',
                      filter: `party_id=eq.${id}`,
                    },
                  ],
                },
              },
            }),
          );
          refresh();
          heartbeat = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN)
              ws.send(
                JSON.stringify({
                  topic: 'phoenix',
                  event: 'heartbeat',
                  payload: {},
                  ref: String(Date.now()),
                }),
              );
          }, 25000);
        });
        ws.addEventListener('message', (e: MessageEvent<string>) => {
          if (stopped) return;
          try {
            const message = JSON.parse(e.data) as { event?: string };
            if (message.event === 'postgres_changes' || message.event === 'phx_reply') refresh();
          } catch {
            /* Ignore frames unrelated to snapshots. */
          }
        });
        ws.addEventListener('close', () => {
          window.clearInterval(heartbeat);
          if (!stopped) retry = window.setTimeout(() => void connect(), 2000);
        });
        ws.addEventListener('error', () => ws.close());
      } catch {
        if (!stopped) retry = window.setTimeout(() => void connect(), 2000);
      }
    };
    void connect();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      window.clearInterval(heartbeat);
      socket?.close();
    };
  }
}
