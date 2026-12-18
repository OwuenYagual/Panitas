import {
  Component,
  ElementRef,
  Injector,
  OnChanges,
  afterNextRender,
  computed,
  inject,
  input,
} from '@angular/core';
import {
  CdkDrag,
  CdkDragDrop,
  CdkDragHandle,
  CdkDropList,
  CdkDropListGroup,
} from '@angular/cdk/drag-drop';
import { WeightBlock, WeightParticipant } from '../domain/party-weights.model';
import { blockKey, internalWeightOf } from '../domain/party-weights.rules';
import { PartyBillsComponent } from './party-bills.component';
import { PartyWeightsFacade } from './party-weights.facade';
export interface WeightRow {
  key: string;
  block: WeightBlock;
  people: WeightParticipant[];
}
@Component({
  selector: 'app-party-weights',
  standalone: true,
  imports: [CdkDrag, CdkDragHandle, CdkDropList, CdkDropListGroup, PartyBillsComponent],
  providers: [PartyWeightsFacade],
  templateUrl: './party-weights.component.html',
  styleUrl: './party-weights.component.scss',
})
export class PartyWeightsComponent implements OnChanges {
  readonly partyId = input.required<string>();
  readonly facade = inject(PartyWeightsFacade);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  readonly internalWeightOf = internalWeightOf;
  readonly limit = Number.MAX_SAFE_INTEGER;
  readonly rows = computed<WeightRow[]>(() => {
    const people = this.facade.baseSnapshot()?.participants ?? [];
    return this.facade.draftBlocks().map((block) => ({
      key: blockKey(block),
      block,
      people: (block.kind === 'single' ? [block.accountId] : block.members.map((m) => m.accountId))
        .map((id) => people.find((p) => p.accountId === id)!)
        .filter(Boolean),
    }));
  });
  readonly singleCount = computed(
    () => this.rows().filter((row) => row.block.kind === 'single').length,
  );
  readonly enterPredicate = (drag: CdkDrag<string>, drop: CdkDropList<WeightRow>): boolean =>
    this.facade.canEdit() &&
    drop.data.block.kind === 'single' &&
    drag.data !== drop.data.block.accountId &&
    this.rows().some((row) => row.block.kind === 'single' && row.block.accountId === drag.data);
  ngOnChanges(): void {
    void this.facade.open(this.partyId());
  }
  initials(name: string): string {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0])
      .join('')
      .toUpperCase();
  }
  names(row: WeightRow): string {
    return row.people.map((p) => p.displayName).join(' y ');
  }
  drop(event: CdkDragDrop<WeightRow, WeightRow, string>): void {
    const target = event.container.data.block;
    if (
      !event.isPointerOverContainer ||
      event.previousContainer === event.container ||
      target.kind !== 'single' ||
      !this.enterPredicate(event.item, event.container)
    )
      return;
    this.join(event.item.data, target.accountId);
  }
  join(source: string, target: string): void {
    if (!this.facade.canEdit()) return;
    this.facade.join(source, target);
    const row = this.rows().find(
      (r) => r.block.kind === 'pair' && r.block.members.some((m) => m.accountId === target),
    );
    if (row) this.focus(row.key);
  }
  choose(target: string): void {
    const source = this.facade.joinSourceAccountId();
    if (source) this.join(source, target);
  }
  separate(row: WeightRow): void {
    const id = row.people[0]?.accountId;
    this.facade.separate(row.key);
    if (id) this.focus(`single:${id}`);
  }
  cancel(): void {
    const source = this.facade.joinSourceAccountId();
    this.facade.cancelJoin();
    if (source) this.focus(`single:${source}`);
  }
  private focus(key: string): void {
    afterNextRender(
      () => {
        const target = Array.from(
          this.element.nativeElement.querySelectorAll<HTMLElement>('[data-block-key]'),
        ).find((el) => el.dataset['blockKey'] === key);
        target?.focus();
      },
      { injector: this.injector },
    );
  }
}
