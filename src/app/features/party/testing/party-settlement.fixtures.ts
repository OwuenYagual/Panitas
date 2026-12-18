export const settlementPeople = [
  { accountId: 'host', displayName: 'Alex' },
  { accountId: 'ana', displayName: 'Ana' },
  { accountId: 'luis', displayName: 'Luis' },
];

export const settlementBills = [
  {
    id: 'first',
    title: 'Comida',
    totalCents: '1001',
    allocations: { host: '334', ana: '222', luis: '445' },
  },
  {
    id: 'second',
    title: 'Taxi',
    totalCents: '300',
    allocations: { host: '100', ana: '200', luis: '0' },
  },
];
