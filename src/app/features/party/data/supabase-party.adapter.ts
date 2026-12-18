import { Injectable } from '@angular/core';
import { SupabaseAuthAdapter } from '../../../core/auth/supabase-auth.adapter';
import { environment } from '../../../../environments/environment';
import { PartyGateway } from '../application/party-gateway';
import {
  CreatePartyInput,
  LobbyParticipant,
  LobbySnapshot,
  PartyError,
  PartySummary,
} from '../domain/party.model';

interface PartyRow {
  id: string;
  name: string;
  currency_code: string;
  starts_at: string;
  description: string | null;
  room_code: string;
  owner_id: string;
  phase: PartySummary['phase'];
  created_at: string;
  finalized_at?: string | null;
  final_total_cents?: string | null;
}
interface ParticipantRow {
  account_id: string;
  joined_at: string;
  profiles: { display_name: string | null } | null;
}

@Injectable({ providedIn: 'root' })
export class SupabasePartyAdapter implements PartyGateway {
  static get configured(): boolean {
    return Boolean(environment.supabaseUrl && environment.supabaseAnonKey);
  }
  constructor(private readonly auth: SupabaseAuthAdapter) {}

  async listMine(accountId: string): Promise<PartySummary[]> {
    const rows = await this.rest<PartyRow[]>(
      `/rest/v1/parties?select=*,party_participants!inner(account_id)&party_participants.account_id=eq.${encodeURIComponent(accountId)}&order=created_at.desc`,
    );
    return rows.map((row) => this.fromRow(row));
  }
  async create(
    input: CreatePartyInput,
    _accountId: string,
    _displayName: string,
  ): Promise<LobbySnapshot> {
    const id = await this.rpc<string>('create_party', {
      p_name: input.name.trim(),
      p_currency_code: input.currencyCode,
      p_starts_at: new Date(input.startsAt).toISOString(),
      p_description: input.description?.trim() || null,
    });
    return this.getLobby(id);
  }

  async findOpenByCode(roomCode: string): Promise<PartySummary | null> {
    const rows = await this.rest<PartyRow[]>(
      `/rest/v1/parties?room_code=eq.${encodeURIComponent(roomCode)}&phase=eq.LOBBY_OPEN&select=*`,
    );
    return rows[0] ? this.fromRow(rows[0]) : null;
  }

  async join(roomCode: string, _accountId: string, _displayName: string): Promise<LobbySnapshot> {
    const id = await this.rpc<string>('join_party', { p_room_code: roomCode });
    return this.getLobby(id);
  }

  async getLobby(partyId: string): Promise<LobbySnapshot> {
    const [partyRows, participantRows] = await Promise.all([
      this.rest<PartyRow[]>(`/rest/v1/parties?id=eq.${encodeURIComponent(partyId)}&select=*`),
      this.rest<ParticipantRow[]>(
        `/rest/v1/party_participants?party_id=eq.${encodeURIComponent(partyId)}&select=account_id,joined_at,profiles(display_name)&order=joined_at.asc`,
      ),
    ]);
    if (!partyRows[0]) throw new PartyError('ROOM_NOT_FOUND', 'No encontramos esta salida.');
    const participants: LobbyParticipant[] = participantRows.map((row) => ({
      accountId: row.account_id,
      displayName: row.profiles?.display_name ?? 'Panita',
      joinedAt: row.joined_at,
    }));
    return {
      party: this.fromRow(partyRows[0]),
      participants,
      participantCount: participants.length,
    };
  }

  observeLobby(partyId: string, listener: (snapshot: LobbySnapshot) => void): () => void {
    let stopped = false;
    let socket: WebSocket | null = null;
    let retryTimer = 0;
    let heartbeatTimer = 0;
    let pollTimer = 0;
    let refreshing = false;
    const refresh = async () => {
      if (stopped || refreshing) return;
      refreshing = true;
      try {
        listener(await this.getLobby(partyId));
      } catch {
        /* Keep the latest snapshot while offline. */
      } finally {
        refreshing = false;
      }
    };
    const connect = async () => {
      if (stopped) return;
      const token = await this.auth.sessionAccessToken();
      if (stopped || !token) return;
      try {
        const endpoint = new URL(
          '/realtime/v1/websocket',
          environment.supabaseUrl.replace(/^http/, 'ws'),
        );
        endpoint.searchParams.set('apikey', environment.supabaseAnonKey);
        endpoint.searchParams.set('vsn', '1.0.0');
        socket = new WebSocket(endpoint);
        socket.addEventListener('open', () => {
          const topic = `realtime:party:${partyId}`;
          socket?.send(
            JSON.stringify({
              topic,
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
                      table: 'party_participants',
                      filter: `party_id=eq.${partyId}`,
                    },
                    {
                      event: 'UPDATE',
                      schema: 'public',
                      table: 'parties',
                      filter: `id=eq.${partyId}`,
                    },
                  ],
                },
              },
            }),
          );
          void refresh();
          heartbeatTimer = window.setInterval(() => {
            if (socket?.readyState === WebSocket.OPEN)
              socket.send(
                JSON.stringify({
                  topic: 'phoenix',
                  event: 'heartbeat',
                  payload: {},
                  ref: String(Date.now()),
                }),
              );
          }, 25_000);
        });
        socket.addEventListener('message', (event: MessageEvent<string>) => {
          try {
            const message = JSON.parse(event.data) as { event?: string };
            if (message.event === 'postgres_changes' || message.event === 'phx_reply')
              void refresh();
          } catch {
            /* Ignore malformed realtime frames. */
          }
        });
        socket.addEventListener('close', () => {
          window.clearInterval(heartbeatTimer);
          if (!stopped) retryTimer = window.setTimeout(() => void connect(), 2_000);
        });
        socket.addEventListener('error', () => socket?.close());
      } catch {
        retryTimer = window.setTimeout(() => void connect(), 2_000);
      }
    };
    void refresh();
    void connect();
    pollTimer = window.setInterval(() => void refresh(), 2_500);
    return () => {
      stopped = true;
      window.clearInterval(pollTimer);
      window.clearInterval(heartbeatTimer);
      window.clearTimeout(retryTimer);
      socket?.close();
    };
  }

  async closeEntry(partyId: string, _accountId: string): Promise<PartySummary> {
    await this.rpc('close_party', { p_party_id: partyId });
    return (await this.getLobby(partyId)).party;
  }

  private async rpc<T>(name: string, body: unknown): Promise<T> {
    return this.rest<T>(`/rest/v1/rpc/${name}`, { method: 'POST', body: JSON.stringify(body) });
  }

  private async rest<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await this.auth.sessionAccessToken();
    if (!token) throw new PartyError('UNAUTHENTICATED', 'Inicia sesión para continuar.');
    const response = await fetch(`${environment.supabaseUrl}${path}`, {
      ...init,
      headers: {
        apikey: environment.supabaseAnonKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
    const body = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) {
      const raw = body && typeof body === 'object' && 'message' in body ? String(body.message) : '';
      const code = raw.includes('ROOM_CLOSED')
        ? 'ROOM_CLOSED'
        : raw.includes('ROOM_NOT_FOUND')
          ? 'ROOM_NOT_FOUND'
          : raw.includes('FORBIDDEN') || response.status === 403
            ? 'FORBIDDEN'
            : response.status === 404
              ? 'ROOM_NOT_FOUND'
              : 'STORAGE_UNAVAILABLE';
      const message =
        code === 'ROOM_CLOSED'
          ? 'El anfitrión ya cerró el ingreso.'
          : code === 'ROOM_NOT_FOUND'
            ? 'No encontramos una salida con ese código.'
            : code === 'FORBIDDEN'
              ? 'Solo el anfitrión puede cerrar el ingreso.'
              : raw || 'No se pudo completar la operación.';
      throw new PartyError(code, message);
    }
    return body as T;
  }

  private fromRow(row: PartyRow): PartySummary {
    return {
      id: row.id,
      name: row.name,
      currencyCode: row.currency_code,
      startsAt: row.starts_at,
      description: row.description,
      roomCode: row.room_code,
      ownerId: row.owner_id,
      phase: row.phase,
      createdAt: row.created_at,
      ...(row.finalized_at ? { finalizedAt: row.finalized_at, finalTotalCents: row.final_total_cents } : {}),
    };
  }
}
