import type { ExclusiveWriter, StoredParty } from '../data/demo-party.store';
import { weightsFixture } from './party-weights.fixtures';
export function serialWriter(): ExclusiveWriter {
  let tail = Promise.resolve();
  return <T>(work: () => T | Promise<T>): Promise<T> => {
    const next = tail.then(work);
    tail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };
}
export function storedFixture(): StoredParty {
  const s = weightsFixture();
  return {
    id: s.partyId,
    name: 'Prueba',
    ownerId: s.ownerId,
    currencyCode: 'USD',
    startsAt: '2026-12-16T12:00:00Z',
    description: null,
    roomCode: '123456',
    phase: 'WEIGHT_CONFIGURATION',
    createdAt: '2026-12-16T12:00:00Z',
    participants: s.participants,
    weights: s.configuration,
  };
}
