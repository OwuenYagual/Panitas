import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTH_PORT } from '../application/party-gateway';
import { DemoPartySettlementAdapter } from '../data/demo-party-settlement.adapter';
import { DemoPartyBillsAdapter } from '../data/demo-party-bills.adapter';
import { DEMO_PARTY_WRITER, PARTIES_KEY } from '../data/demo-party.store';
import { PARTY_BILLS_GATEWAY } from '../domain/party-bills.model';
import { partyId, personId, weightsFixture } from '../testing/party-weights.fixtures';
import { serialWriter, storedFixture } from '../testing/party-weights.store-fixtures';
import { PartyBillsComponent } from './party-bills.component';

describe('PartyBillsComponent', () => {
  afterEach(() => {
    localStorage.removeItem(PARTIES_KEY);
    vi.restoreAllMocks();
  });
  async function render(index: number) {
    localStorage.setItem(
      PARTIES_KEY,
      JSON.stringify([{ ...storedFixture(), weights: weightsFixture(3, 1).configuration }]),
    );
    TestBed.configureTestingModule({
      imports: [PartyBillsComponent],
      providers: [
        { provide: AUTH_PORT, useValue: { currentAccount: () => ({ id: personId(index) }) } },
        { provide: DEMO_PARTY_WRITER, useValue: serialWriter() },
        { provide: PARTY_BILLS_GATEWAY, useExisting: DemoPartyBillsAdapter },
      ],
    });
    const f = TestBed.createComponent(PartyBillsComponent);
    f.componentRef.setInput('partyId', partyId);
    f.detectChanges();
    await vi.waitFor(() => expect(f.componentInstance.facade.snapshot()).toBeTruthy());
    await f.whenStable();
    const root: HTMLElement = f.nativeElement;
    const find = (s: string) => root.querySelector<HTMLElement>(s)!;
    const click = async (s: string) => {
      find(s).click();
      await f.whenStable();
    };
    return { find, click, f };
  }
  it('calculates the preview and submits, edits and confirms removal', async () => {
    const { find, click, f } = await render(0);
    const fill = async (name: string, value: string) => {
      const field = find('[name=' + name + ']') as HTMLInputElement;
      field.value = value;
      field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input'));
      await f.whenStable();
    };
    await click('.bill-area > button');
    await fill('title', 'Cena');
    await fill('amount', '10,00');
    await fill('chargeKind', 'tip');
    await fill('chargeValue', '10');
    expect(find('form p').textContent).toContain('11.00');
    await click('form button');
    expect(find('.ticket p').textContent).toContain('11.00');
    await click('.ticket button');
    await fill('amount', '12');
    await fill('chargeKind', 'none');
    await click('form button');
    expect(find('.ticket p').textContent).toContain('12.00');
    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    await click('.ticket button:last-child');
    expect(find('.ticket')).toBeTruthy();
    await click('.ticket button:last-child');
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(find('.ticket')).toBeNull();
    expect(find('.bill-head').textContent).toContain('0.00');
    f.componentInstance.facade.dispose();
  });
  it('validates the checklist and restores the saved selection for editing', async () => {
    const { find, click, f } = await render(0);
    await click('.bill-area > button');
    const toggle = 'input[role="switch"]';
    const checkbox = (index: number) => '.participant-checklist li:nth-child(' + index + ') input';
    const checked = (s: string) => (find(s) as HTMLInputElement).checked;
    expect(checked(toggle)).toBe(false);
    await click(toggle);
    for (const i of [1, 2, 3]) {
      expect(checked(checkbox(i))).toBe(true);
      await click(checkbox(i));
    }
    expect((find('form button[type=submit]') as HTMLButtonElement).disabled).toBe(true);
    expect(find('.participant-error').textContent).toContain('al menos una persona');
    await click(checkbox(2));
    f.componentInstance.title.set('Cena');
    f.componentInstance.amount.set('10');
    await f.whenStable();
    await click('form button[type=submit]');
    expect(find('.participant-sticker').textContent).toContain('Solo 1 de 3');
    expect(find('.ticket-shares .excluded-participant').textContent).toContain('Sin participación');
    await click('.ticket-actions button');
    expect(checked(toggle)).toBe(true);
    expect([1, 2, 3].map((i) => checked(checkbox(i)))).toEqual([false, true, false]);
    f.componentInstance.title.set('Cena editada');
    await click('form button[type=submit]');
    expect(f.componentInstance.facade.snapshot()?.bills[0].includedParticipantIds).toEqual([
      personId(1),
    ]);
    expect(
      f.componentInstance.facade.snapshot()?.bills[0].allocations.map((row) => row.amountCents),
    ).toEqual([0, 1000, 0]);
    await click('.ticket-actions button');
    await click(toggle);
    await click('form button[type=submit]');
    expect(find('.participant-sticker')).toBeNull();
    expect(f.componentInstance.facade.snapshot()?.bills[0].includedParticipantIds).toBeNull();
    f.componentInstance.facade.dispose();
  });
  it('keeps an edited selection open until the host confirms the payment impact', async () => {
    const { find, click, f } = await render(0);
    const hostBills = TestBed.inject(DemoPartyBillsAdapter);
    const draft = {
      title: 'Taxi',
      baseCents: 900,
      category: 'transport',
      charge: { kind: 'none' },
    } as const;
    await hostBills.mutate({
      partyId,
      requestId: crypto.randomUUID(),
      expectedBillsRevision: 0,
      kind: 'create',
      draft,
    });
    await hostBills.mutate({
      partyId,
      requestId: crypto.randomUUID(),
      expectedBillsRevision: 1,
      kind: 'create',
      draft: { ...draft, title: 'Cena' },
    });
    const guest = Injector.create({
      parent: TestBed.inject(Injector),
      providers: [
        DemoPartySettlementAdapter,
        { provide: AUTH_PORT, useValue: { currentAccount: () => ({ id: personId(1) }) } },
      ],
    }).get(DemoPartySettlementAdapter);
    await guest.command({
      partyId,
      requestId: crypto.randomUUID(),
      expectedRevision: (await guest.read(partyId)).revision,
      action: { kind: 'payment', accountId: personId(1), action: 'report' },
    });
    await f.whenStable();
    await click('.ticket-actions button');
    await click('input[role="switch"]');
    await click('.participant-checklist li:nth-child(2) input');
    await click('form button[type=submit]');
    const impact = '[aria-label="Impacto en la liquidación"]';
    expect((f.nativeElement as HTMLElement).querySelectorAll(impact)).toHaveLength(1);
    expect(find(impact).textContent).toContain('El pago vuelve a pendiente');
    expect(find('form')).toBeTruthy();
    expect(
      f.componentInstance.facade.snapshot()?.bills[0].includedParticipantIds ?? null,
    ).toBeNull();
    await click(impact + ' button:first-of-type');
    expect(find(impact)).toBeNull();
    expect(find('form')).toBeTruthy();
    expect(f.componentInstance.includedParticipantIds()).toEqual([personId(0), personId(2)]);
    await click('form button[type=submit]');
    await click(impact + ' button:last-of-type');
    expect(find('form')).toBeNull();
    expect(f.componentInstance.facade.snapshot()?.bills[0].includedParticipantIds).toEqual([
      personId(0),
      personId(2),
    ]);
    expect(
      (await guest.read(partyId)).participants.find((p) => p.accountId === personId(1))
        ?.paymentStatus,
    ).toBe('pending');
  });

  it('refuses to overwrite a selection changed in another session', async () => {
    const { click, f } = await render(0);
    const host = TestBed.inject(DemoPartyBillsAdapter);
    const draft = {
      title: 'Taxi',
      baseCents: 900,
      category: 'transport',
      charge: { kind: 'none' },
    } as const;
    const result = await host.mutate({
      partyId,
      requestId: crypto.randomUUID(),
      expectedBillsRevision: 0,
      kind: 'create',
      draft: { ...draft, includedParticipantIds: [personId(0)] },
    });
    await f.whenStable();
    await click('.ticket-actions button');
    await host.mutate({
      partyId,
      requestId: crypto.randomUUID(),
      expectedBillsRevision: 1,
      kind: 'update',
      billId: result.snapshot.bills[0].id,
      draft: { ...draft, includedParticipantIds: [personId(2)] },
    });
    await vi.waitFor(() => expect(f.componentInstance.facade.snapshot()?.billsRevision).toBe(2));
    await click('form button[type=submit]');
    expect(f.componentInstance.facade.error()).toContain('Vuelve a abrir Editar');
    expect((await host.getSnapshot(partyId)).bills[0].includedParticipantIds).toEqual([
      personId(2),
    ]);
  });

  it('shows a guest their share, clears unread notices and skips historical toasts', async () => {
    const { find, click, f } = await render(1);
    expect(find('.bill-area > button')).toBeNull();
    const host = Injector.create({
      parent: TestBed.inject(Injector),
      providers: [
        DemoPartyBillsAdapter,
        { provide: AUTH_PORT, useValue: { currentAccount: () => ({ id: personId(0) }) } },
      ],
    }).get(DemoPartyBillsAdapter);
    await host.mutate({
      partyId,
      requestId: crypto.randomUUID(),
      expectedBillsRevision: 0,
      kind: 'create',
      draft: { title: 'Cena', baseCents: 1000, category: 'restaurant', charge: { kind: 'none' } },
    });

    await f.whenStable();
    expect(find('.ticket button')).toBeNull();
    expect(find('aside').textContent).toContain('3.33');
    await click('aside button');
    await f.componentInstance.facade.open(partyId);
    await f.whenStable();
    expect(find('aside')).toBeNull();
    expect(find('.badge').textContent).toBe('1');
    await click('.bill-head button');
    expect(find('.notice-list').textContent).toContain('3.33');
    expect(find('.badge').textContent).toBe('0');
    f.componentInstance.facade.dispose();
  });
});
