import { DemoPartyStore } from './demo-party.store';
import { serialWriter } from '../testing/party-weights.store-fixtures';
import { beforeEach, describe, expect, it } from 'vitest';
import { DemoPartyAdapter } from './demo-party.adapter';
import { PartyError } from '../domain/party.model';

const createInput = {
  name: 'Viernes de bolos',
  currencyCode: 'USD',
  startsAt: '2026-12-19T20:00',
  description: '',
};

beforeEach(() => localStorage.clear());

describe('DemoPartyAdapter', () => {
  it('creates a six-digit code and includes the host as the first participant', async () => {
    const adapter = new DemoPartyAdapter(new DemoPartyStore(serialWriter()));
    const lobby = await adapter.create(createInput, 'host-1', 'Alex');
    expect(lobby.party.roomCode).toMatch(/^\d{6}$/);
    expect(lobby.participants).toHaveLength(1);
    expect(lobby.participants[0].accountId).toBe('host-1');
    expect(lobby.participantCount).toBe(1);
  });

  it('joins idempotently and broadcasts the same membership count', async () => {
    const adapter = new DemoPartyAdapter(new DemoPartyStore(serialWriter()));
    const lobby = await adapter.create(createInput, 'host-1', 'Alex');
    const first = await adapter.join(lobby.party.roomCode, 'guest-1', 'Sam');
    const second = await adapter.join(lobby.party.roomCode, 'guest-1', 'Sam');
    expect(first.participantCount).toBe(2);
    expect(second.participantCount).toBe(2);
    expect(second.participants.filter((person) => person.accountId === 'guest-1')).toHaveLength(1);
  });

  it('rejects unknown or closed rooms and prevents non-host close', async () => {
    const adapter = new DemoPartyAdapter(new DemoPartyStore(serialWriter()));
    await expect(adapter.join('000000', 'guest', 'Sam')).rejects.toMatchObject({
      code: 'ROOM_NOT_FOUND',
    });
    const lobby = await adapter.create(createInput, 'host', 'Alex');
    await expect(adapter.closeEntry(lobby.party.id, 'guest')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await adapter.closeEntry(lobby.party.id, 'host');
    await expect(adapter.join(lobby.party.roomCode, 'new-guest', 'Sam')).rejects.toMatchObject({
      code: 'ROOM_CLOSED',
    });
  });

  it('publishes lobby snapshots when local storage state changes', async () => {
    const adapter = new DemoPartyAdapter(new DemoPartyStore(serialWriter()));
    const lobby = await adapter.create(createInput, 'host', 'Alex');
    let count = 0;
    const unsubscribe = adapter.observeLobby(lobby.party.id, (snapshot) => {
      count = snapshot.participantCount;
    });
    await adapter.join(lobby.party.roomCode, 'guest', 'Sam');
    await new Promise((resolve) => setTimeout(resolve, 950));
    expect(count).toBe(2);
    unsubscribe();
  });
});
