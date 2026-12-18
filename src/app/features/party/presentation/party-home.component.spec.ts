import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { AUTH_PORT, PARTY_GATEWAY } from '../application/party-gateway';
import { PARTY_WEIGHTS_GATEWAY } from '../application/party-weights.gateway';
import { PartyHomeComponent } from './party-home.component';
import { LobbySnapshot, PartyPhase } from '../domain/party.model';
import { weightsFixture, personId, partyId } from '../testing/party-weights.fixtures';

async function setup(phase: PartyPhase | null, dashboard = false) {
  const weights = weightsFixture();
  let current = phase;
  const getLobby = async (): Promise<LobbySnapshot> => ({
    party: {
      id: partyId,
      name: 'Viernes de bolos',
      currencyCode: 'USD',
      startsAt: '2026-12-19T20:00:00Z',
      description: null,
      roomCode: '123456',
      ownerId: personId(0),
      phase: current ?? 'LOBBY_OPEN',
      createdAt: '2026-12-16T12:00:00Z',
    },
    participants: weights.participants,
    participantCount: 3,
  });
  await TestBed.configureTestingModule({
    imports: [PartyHomeComponent],
    providers: [
      provideRouter([]),
      {
        provide: ActivatedRoute,
        useValue: {
          snapshot: {
            paramMap: { get: (name: string) => (phase && !dashboard && name === 'partyId' ? partyId : null) },
            queryParamMap: { get: () => null },
          },
        },
      },
      {
        provide: AUTH_PORT,
        useValue: {
          currentAccount: () =>
            phase ? { id: personId(0), displayName: 'Alex', email: 'host@example.test' } : null,
        },
      },
      {
        provide: PARTY_GATEWAY,
        useValue: {
          getLobby,
          listMine: async () => [{ ...(await getLobby()).party, phase: 'FINALIZED', finalizedAt: '2026-12-17T12:00:00Z', finalTotalCents: '1301' }],
          observeLobby: () => () => undefined,
          closeEntry: async () => {
            current = 'WEIGHT_CONFIGURATION';
            return (await getLobby()).party;
          },
        },
      },
      {
        provide: PARTY_WEIGHTS_GATEWAY,
        useValue: { getSnapshot: async () => weights, observe: () => () => undefined },
      },
    ],
  }).compileComponents();
  const f = TestBed.createComponent(PartyHomeComponent);
  f.detectChanges();
  await new Promise((done) => setTimeout(done, 0));
  await f.whenStable();
  f.detectChanges();
  return f;
}
describe('PartyHomeComponent', () => {
  it('opens Login and exposes registration through a secondary action', async () => {
    const f = await setup(null);
    const p = f.nativeElement as HTMLElement;
    expect(p.querySelector('h1')?.textContent).toBe('Login');
    expect(p.querySelector('input[name="displayName"]')).toBeNull();
    expect(p.textContent).toContain('Crear cuenta');
  });
  it('keeps the roster and invitation only while open', async () => {
    const f = await setup('LOBBY_OPEN');
    const p = f.nativeElement as HTMLElement;
    expect(p.querySelector('.count-sticker')?.textContent?.trim()).toBe('3');
    expect(p.querySelectorAll('.participant-row')).toHaveLength(3);
    expect(p.textContent).toContain('123456');
    expect(p.querySelector('app-party-weights')).toBeNull();
  });
  it('reopens a closed party as exactly one weights list without lobby roster or QR', async () => {
    const f = await setup('WEIGHT_CONFIGURATION');
    const p = f.nativeElement as HTMLElement;
    expect(p.textContent).toContain('Configurar pesos');
    expect(p.querySelector('.roster-paper')).toBeNull();
    expect(p.querySelector('app-qr-code')).toBeNull();
    expect(p.querySelectorAll('[data-person-id]')).toHaveLength(3);
  });
  it('muestra la Salida finalizada una vez en Inicio y una vez en Perfil', async () => {
    const f = await setup('FINALIZED', true);
    const element = f.nativeElement as HTMLElement;
    const tickets = () => [...element.querySelectorAll('.party-ticket')].filter(ticket =>
      ticket.textContent?.includes('Finalizada') && ticket.textContent.includes('USD 13.01'));
    expect(tickets()).toHaveLength(1);
    await f.componentInstance.selectView('profile');
    f.detectChanges();
    expect(element.querySelector('h1')?.textContent).toBe('Perfil');
    expect(tickets()).toHaveLength(1);
  });
  it('replaces the open roster after closing entry', async () => {
    const f = await setup('LOBBY_OPEN');
    const p = f.nativeElement as HTMLElement;
    const close = Array.from(p.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Cerrar ingreso'),
    );
    close!.click();
    await new Promise((done) => setTimeout(done, 0));
    await f.whenStable();
    f.detectChanges();
    await new Promise((done) => setTimeout(done, 0));
    await f.whenStable();
    f.detectChanges();
    expect(p.querySelector('.roster-paper')).toBeNull();
    expect(p.querySelectorAll('[data-person-id]')).toHaveLength(3);
  });
});
