# Contratos: Party Lobby

Este contrato es independiente del SDK del proveedor. Los tipos siguientes describen el
puerto de aplicación y los datos observables; los adaptadores Supabase y simulado deben
cumplir la misma semántica.

## Tipos

```ts
type AuthProvider = 'google' | 'facebook';

type PartyPhase = 'LOBBY_OPEN' | 'WEIGHT_CONFIGURATION';

interface PartySummary {
  id: string;
  name: string;
  currencyCode: string;
  startsAt: string; // ISO 8601 con zona horaria
  description: string | null;
  roomCode: string;
  ownerId: string;
  phase: PartyPhase;
}

interface LobbyParticipant {
  accountId: string;
  displayName: string;
  joinedAt: string;
}

interface LobbySnapshot {
  party: PartySummary;
  participants: LobbyParticipant[];
  participantCount: number; // debe coincidir con participants.length
}
```

## Puertos de aplicación

```ts
interface AuthPort {
  signUpWithEmail(email: string, password: string): Promise<void>;
  signInWithEmail(email: string, password: string): Promise<void>;
  signInWithProvider(provider: AuthProvider): Promise<void>;
  updateDisplayName(displayName: string): Promise<void>;
  currentAccount(): Promise<{ id: string; displayName: string | null } | null>;
}

interface PartyGateway {
  create(input: {
    name: string;
    currencyCode: string;
    startsAt: string;
    description?: string;
  }): Promise<PartySummary>;
  findOpenByCode(roomCode: string): Promise<PartySummary | null>;
  join(roomCode: string): Promise<LobbySnapshot>;
  getLobby(partyId: string): Promise<LobbySnapshot>;
  observeLobby(partyId: string, onChange: (snapshot: LobbySnapshot) => void): () => void;
  closeEntry(partyId: string): Promise<PartySummary>;
}
```

## Semántica y errores

- `create` exige sesión y perfil con `displayName`; el backend asigna propietario, código y fase.
- `join` exige sesión/perfil, busca por código y confirma una sola membresía por cuenta.
  Falla con `ROOM_NOT_FOUND`, `ROOM_CLOSED`, `PROFILE_INCOMPLETE` o `UNAUTHENTICATED`.
- `closeEntry` solo cambia la fase si el usuario autenticado es `ownerId` y la fase actual
  es `LOBBY_OPEN`; falla con `FORBIDDEN` o `ROOM_CLOSED` en otro caso.
- `observeLobby` emite snapshots actualizados; al reanudar conexión, el adaptador debe
  obtener snapshot autoritativo para recuperar eventos perdidos.
- Cada snapshot cumple `participantCount === participants.length` e incluye al anfitrión.
- La autorización debe repetirse en backend/RLS; ocultar botones o proteger rutas no basta.

## QR

La URL pública de ingreso tiene forma `/join/{roomCode}`. El código es el único dato de
sala en el QR. El acceso posterior requiere iniciar sesión y unirse a una sala abierta.
