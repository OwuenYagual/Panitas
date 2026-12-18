import { CdkDragDrop } from '@angular/cdk/drag-drop';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { AUTH_PORT } from '../application/party-gateway';
import { PARTY_WEIGHTS_GATEWAY } from '../application/party-weights.gateway';
import { PartyWeightsComponent, WeightRow } from './party-weights.component';
import { weightsFixture, personId, partyId } from '../testing/party-weights.fixtures';
import { ConfirmWeightsInput, WeightsError } from '../domain/party-weights.model';

describe('weights component', () => {
  let actor: string;
  const getSnapshot = vi.fn(async () => weightsFixture());
  const confirm = vi.fn(async (input: ConfirmWeightsInput) => {
    const s = weightsFixture(3, 1);
    s.configuration.blocks = [...input.blocks];
    s.configuration.lastRequestId = input.requestId;
    return s;
  });
  beforeEach(() => {
    actor = personId(0);
    vi.clearAllMocks();
    getSnapshot.mockResolvedValue(weightsFixture());
    TestBed.configureTestingModule({
      imports: [PartyWeightsComponent],
      providers: [
        { provide: AUTH_PORT, useValue: { currentAccount: () => ({ id: actor }) } },
        {
          provide: PARTY_WEIGHTS_GATEWAY,
          useValue: { getSnapshot, confirm, observe: () => () => undefined },
        },
      ],
    });
  });
  async function setup() {
    const f = TestBed.createComponent(PartyWeightsComponent);
    f.componentRef.setInput('partyId', partyId);
    f.detectChanges();
    await new Promise((done) => setTimeout(done, 0));
    await f.whenStable();
    f.detectChanges();
    return f;
  }
  it('renders exactly one row per account, initials and direct weight controls', async () => {
    const f = await setup();
    const page = f.nativeElement as HTMLElement;
    expect(page.querySelectorAll('[data-person-id]')).toHaveLength(3);
    expect(page.textContent).toContain('Configurar pesos');
    const buttons = page.querySelectorAll<HTMLButtonElement>('[data-action="increase"]');
    buttons[0].click();
    f.detectChanges();
    expect(page.querySelector('[data-weight]')?.textContent).toContain('2x');
    page.querySelector<HTMLButtonElement>('[data-action="decrease"]')!.click();
    f.detectChanges();
    expect(page.querySelector<HTMLButtonElement>('[data-action="decrease"]')!.disabled).toBe(true);
  });
  it('joins through the same list and separates without losing participants', async () => {
    const f = await setup();
    const page = f.nativeElement as HTMLElement;
    page.querySelector<HTMLButtonElement>('[data-action="join"]')!.click();
    f.detectChanges();
    page.querySelector<HTMLButtonElement>('[data-action="choose"]')!.click();
    f.detectChanges();
    await new Promise((done) => setTimeout(done, 0));
    await f.whenStable();
    expect(page.querySelectorAll('[data-pair]')).toHaveLength(1);
    expect(page.querySelectorAll('[data-person-id]')).toHaveLength(3);
    expect(page.textContent).toContain('Peso grupo');
    expect(page.textContent).toContain('Reparto interno');
    page.querySelector<HTMLButtonElement>('[data-action="increase-internal"]')!.click();
    f.detectChanges();
    expect(page.querySelector('[data-pair] [data-weight]')?.textContent).toContain('1x');
    expect(page.querySelector('[data-internal-weight]')?.textContent).toContain('2x');
    page.querySelector<HTMLButtonElement>('[data-pair] [data-action="increase"]')!.click();
    f.detectChanges();
    expect(page.querySelector('[data-pair] [data-weight]')?.textContent).toContain('2x');
    expect(page.querySelector('[data-internal-weight]')?.textContent).toContain('2x');
    page.querySelector<HTMLButtonElement>('[data-action="separate"]')!.click();
    f.detectChanges();
    await new Promise((done) => setTimeout(done, 0));
    await f.whenStable();
    expect(page.querySelectorAll('[data-pair]')).toHaveLength(0);
    expect(page.querySelectorAll('[data-person-id]')).toHaveLength(3);
  });
  it('cancels selection via Escape', async () => {
    const f = await setup();
    const page = f.nativeElement as HTMLElement;
    page.querySelector<HTMLButtonElement>('[data-action="join"]')!.click();
    f.detectChanges();
    page
      .querySelector('.weights-screen')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    f.detectChanges();
    expect(page.querySelector('[data-action="choose"]')).toBeNull();
  });
  it('ignores outside drops and merges a valid target without sorting', async () => {
    const f = await setup();
    const component = f.componentInstance;
    const rows = component.rows();
    const event = {
      isPointerOverContainer: false,
      item: { data: personId(0) },
      previousContainer: { data: rows[0] },
      container: { data: rows[1] },
    } as unknown as CdkDragDrop<WeightRow, WeightRow, string>;
    component.drop(event);
    expect(component.rows()).toHaveLength(3);
    event.isPointerOverContainer = true;
    component.drop(event);
    f.detectChanges();
    await new Promise((done) => setTimeout(done, 0));
    await f.whenStable();
    expect(component.rows()).toHaveLength(2);
    expect(component.rows()[0].block.kind).toBe('pair');
    expect((f.nativeElement as HTMLElement).querySelector('.pair-row.cdk-drag')).toBeNull();
  });
  it('shows read only rows to guests', async () => {
    actor = personId(1);
    const f = await setup();
    const page = f.nativeElement as HTMLElement;
    expect(page.querySelectorAll('[data-person-id]')).toHaveLength(3);
    expect(page.querySelector('[data-action="increase"]')).toBeNull();
    expect(page.querySelector('[data-action="confirm"]')).toBeNull();
  });
  it('confirms equal parts without edits and reports only acknowledged success', async () => {
    const f = await setup();
    const page = f.nativeElement as HTMLElement;
    page.querySelector<HTMLButtonElement>('[data-action="confirm"]')!.click();
    f.detectChanges();
    expect(page.querySelector<HTMLButtonElement>('[data-action="confirm"]')!.disabled).toBe(true);
    await new Promise((done) => setTimeout(done, 0));
    await f.whenStable();
    f.detectChanges();
    expect(page.textContent).toContain('Reparto confirmado');
    expect(confirm).toHaveBeenCalledTimes(1);
  });
  it('keeps the failed draft and offers retry without false success', async () => {
    const f = await setup();
    const page = f.nativeElement as HTMLElement;
    page.querySelector<HTMLButtonElement>('[data-action="increase"]')!.click();
    f.detectChanges();
    confirm.mockRejectedValueOnce(new WeightsError('STORAGE_UNAVAILABLE'));
    page.querySelector<HTMLButtonElement>('[data-action="confirm"]')!.click();
    await new Promise((done) => setTimeout(done, 0));
    await f.whenStable();
    f.detectChanges();
    expect(page.textContent).not.toContain('Reparto confirmado');
    expect(page.querySelector('[data-weight]')?.textContent).toContain('2x');
    expect(page.querySelector<HTMLButtonElement>('[data-action="confirm"]')!.disabled).toBe(false);
    page.querySelector<HTMLButtonElement>('[data-action="confirm"]')!.click();
    await new Promise((done) => setTimeout(done, 0));
    await f.whenStable();
    f.detectChanges();
    expect(page.textContent).toContain('Reparto confirmado');
  });
  it('provides retry on failed loading without any confirmable empty list', async () => {
    getSnapshot.mockRejectedValueOnce(new WeightsError('STORAGE_UNAVAILABLE'));
    const f = await setup();
    const page = f.nativeElement as HTMLElement;
    expect(page.querySelector('[data-action="confirm"]')).toBeNull();
    expect(page.querySelector('[data-action="reload"]')).not.toBeNull();
  });
});
