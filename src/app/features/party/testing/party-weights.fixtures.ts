import { WeightsSnapshot } from '../domain/party-weights.model';
export const partyId = '30000000-0000-4000-8000-000000000001';
export const personId = (index: number) =>
  `20000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
export function weightsFixture(count = 3, revision = 0): WeightsSnapshot {
  const participants = Array.from({ length: count }, (_, index) => ({
    accountId: personId(index),
    displayName: index < 2 ? 'Alex' : `Participante de nombre largo ${index}`,
    joinedAt: new Date(Date.UTC(2026, 11, 16, 12, 0, index)).toISOString(),
  }));
  return {
    partyId,
    ownerId: personId(0),
    phase: 'WEIGHT_CONFIGURATION',
    participants,
    configuration: {
      partyId,
      revision,
      blocks: participants.map((p) => ({ kind: 'single', accountId: p.accountId, weight: 1 })),
      confirmedAt: revision ? '2026-12-16T12:30:00.000Z' : null,
      confirmedBy: revision ? personId(0) : null,
      lastRequestId: revision ? '40000000-0000-4000-8000-000000000001' : null,
      lastExpectedRevision: revision ? revision - 1 : null,
    },
  };
}
export function pairedFixture(): WeightsSnapshot {
  const s = weightsFixture(3, 1);
  s.configuration.blocks = [
    {
      kind: 'pair',
      members: [
        { accountId: personId(0), previousWeight: 2 },
        { accountId: personId(1), previousWeight: 3 },
      ],
      weight: 1,
    },
    { kind: 'single', accountId: personId(2), weight: 2 },
  ];
  return s;
}
