import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { PARTY_SETTLEMENT_GATEWAY, PartySettlementGateway } from '../application/party-settlement.gateway';
import { SettlementNotice, SettlementSnapshot } from '../domain/party-settlement.model';
import { projectSettlement } from '../domain/party-settlement.rules';
import { settlementBills, settlementPeople } from '../testing/party-settlement.fixtures';
import { PartySettlementComponent } from './party-settlement.component';

describe('ticket de liquidación', () => {
  async function open(accountId: string, finalized = false, overrides: Partial<SettlementSnapshot> = {}, notices: SettlementNotice[] = []) {
    const detail: SettlementSnapshot = {
      party: { id: 'party-1', name: 'Cena', ownerId: 'host', currencyCode: 'USD',
        createdAt: '2026-12-17', phase: finalized ? 'FINALIZED' : 'WEIGHT_CONFIGURATION' },
      bills: settlementBills, revision: '9', billsRevision: '2', pairs: [['ana', 'luis']], coverages: [],
      ...projectSettlement('host', settlementPeople, settlementBills, {}, []),
      ...overrides,
    };
    const command = vi.fn().mockResolvedValue(undefined);
    const gateway: PartySettlementGateway = {
      read: async () => detail,
      notices: async () => notices,
      markRead: async () => {},
      command,
      observe: (_, refresh, connection) => { connection(true); refresh(); return () => {}; },
    };
    await TestBed.configureTestingModule({
      imports: [PartySettlementComponent],
      providers: [{ provide: PARTY_SETTLEMENT_GATEWAY, useValue: gateway }],
    }).compileComponents();
    const fixture = TestBed.createComponent(PartySettlementComponent);
    fixture.componentRef.setInput('partyId', 'party-1');
    fixture.componentRef.setInput('accountId', accountId);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.view()).not.toBeNull());
    await fixture.whenStable();
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const button = (name: string) => [...element.querySelectorAll('button')].find(b => b.textContent?.trim() === name);
    return { element, command, button, update: () => fixture.detectChanges() };
  }

  it('muestra el total exacto y permite declarar solo el pago propio', async () => {
    const { element, command, button } = await open('ana');
    expect(element.textContent).toContain('USD 13.01');
    expect(element.textContent).toContain('USD 8.67');
    expect(button('Finalizar Salida')).toBeUndefined();
    expect(button('Confirmar pago')).toBeUndefined();
    button('Ya pagué')?.click();
    expect(command).toHaveBeenCalledWith(expect.objectContaining({
      action: { kind: 'payment', accountId: 'ana', action: 'report' }, expectedRevision: '9',
    }));
  });

  it('pide confirmar un cierre irreversible y permite cancelar', async () => {
    const { command, button, update } = await open('host');
    button('Finalizar Salida')?.click();
    update();
    expect(button('Confirmar cierre')).toBeDefined();
    button('Cancelar')?.click();
    update();
    expect(button('Confirmar cierre')).toBeUndefined();
    expect(command).not.toHaveBeenCalled();
    button('Finalizar Salida')?.click();
    update();
    button('Confirmar cierre')?.click();
    expect(command).toHaveBeenCalledWith(expect.objectContaining({ action: { kind: 'finalize' } }));
  });

  it('muestra avisos y el total exacto de una oferta en filas sin cambiar las acciones', async () => {
    const { element, button, command, update } = await open('host', false, {
      coverages: [{
        id: 'offer', payerId: 'host', scope: 'person', target: ['ana'],
        status: 'pending', approvals: [],
        lines: [
          { billId: 'first', beneficiaryId: 'ana', cents: '9007199254740991' },
          { billId: 'second', beneficiaryId: 'ana', cents: '2' },
        ],
      }],
    }, [{
      id: 'expired', recipientId: 'host', actorId: 'ana', kind: 'expired',
      scope: 'person', coverageId: 'old', cents: '422', readAt: null,
    }]);
    expect(element.querySelector('.metrics')?.textContent).toContain('USD 13.01');
    expect(element.querySelector('.notice-banner .stamp')?.textContent).toContain('Caducada');
    expect(element.querySelector('.coverage-total .money')?.textContent).toContain('USD 90071992547409.93');
    expect(element.querySelectorAll('.coverage-ticket .ledger-list li')).toHaveLength(2);
    button('Avisos (1)')?.click();
    update();
    expect(element.querySelector('.notice-latest')?.textContent).toContain('USD 4.22');
    button('Cancelar oferta')?.click();
    expect(command).toHaveBeenCalledWith(expect.objectContaining({
      action: { kind: 'decision', coverageId: 'offer', action: 'cancel', asHost: false },
    }));
  });

  it('ofrece compartir en el detalle cerrado sin acciones de escritura', async () => {
    const { element, button } = await open('host', true);
    expect(element.textContent).toContain('Finalizada');
    expect(button('Compartir resumen')).toBeDefined();
    expect(button('Cubrir')).toBeUndefined();
    expect(button('Finalizar Salida')).toBeUndefined();
  });
});
