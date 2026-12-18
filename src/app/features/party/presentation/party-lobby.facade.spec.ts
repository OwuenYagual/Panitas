import { describe, expect, it } from 'vitest';
import { PartyLobbyFacade } from './party-lobby.facade';
import { LobbySnapshot } from '../domain/party.model';

const snapshot: LobbySnapshot = {
  party: {
    id: 'p1',
    name: 'Bolos',
    currencyCode: 'USD',
    startsAt: '2026-12-19T20:00:00Z',
    description: null,
    roomCode: '123456',
    ownerId: 'host',
    phase: 'LOBBY_OPEN',
    createdAt: '2026-12-19T10:00:00Z',
  },
  participants: [{ accountId: 'host', displayName: 'Alex', joinedAt: '2026-12-19T10:00:00Z' }],
  participantCount: 1,
};

describe('PartyLobbyFacade', () => {
  it('keeps the snapshot and participant count in sync with observed updates', () => {
    let notify: ((next: LobbySnapshot) => void) | undefined;
    const gateway = {
      getLobby: async () => snapshot,
      observeLobby: (_id: string, listener: (next: LobbySnapshot) => void) => {
        notify = listener;
        return () => undefined;
      },
    };
    const facade = new PartyLobbyFacade(gateway as never);
    facade.start(snapshot);
    notify?.({
      ...snapshot,
      participantCount: 2,
      participants: [
        ...snapshot.participants,
        { accountId: 'g', displayName: 'Sol', joinedAt: 'later' },
      ],
    });
    expect(facade.snapshot()?.participantCount).toBe(facade.snapshot()?.participants.length);
  });
});
