import { PartySettlementComponent } from './party-settlement.component';
import { exactMoney, type SettlementNotice } from '../domain/party-settlement.model';
import { PARTY_SETTLEMENT_GATEWAY } from '../application/party-settlement.gateway';
import { observeSettlementSnapshots } from '../data/observe-settlement-snapshots';
import { PartyWeightsComponent } from './party-weights.component';
import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthPort } from '../../../core/auth/auth.port';

import { AccountProfile } from '../../../core/auth/account-profile.model';
import { AUTH_PORT, PARTY_GATEWAY } from '../application/party-gateway';
import { PartyLobbyFacade } from './party-lobby.facade';
import {
  validateCreateParty,
  validateDisplayName,
  validateRoomCode,
} from '../domain/party.validation';
import { AuthProvider } from '../../../core/auth/auth-provider';
import { SupabaseAuthAdapter } from '../../../core/auth/supabase-auth.adapter';
import { LobbySnapshot, PartyError, PartySummary } from '../domain/party.model';
import {
  ClosePartyEntryUseCase,
  CreatePartyUseCase,
  JoinPartyUseCase,
} from '../application/party.use-cases';
import { QrCodeComponent } from './qr-code.component';

function localDateInputValue(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

@Component({
  selector: 'app-party-home',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, QrCodeComponent, PartyWeightsComponent, PartySettlementComponent],
  templateUrl: './party-home.component.html',
  styleUrl: './party-home.component.scss',
})
export class PartyHomeComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth: AuthPort = inject(AUTH_PORT);
  private readonly partyGateway = inject(PARTY_GATEWAY);
  private readonly createPartyUseCase = inject(CreatePartyUseCase);
  private readonly joinPartyUseCase = inject(JoinPartyUseCase);
  private readonly closeEntryUseCase = inject(ClosePartyEntryUseCase);
  private readonly lobbyFacade = inject(PartyLobbyFacade);

  readonly account = signal<AccountProfile | null>(this.auth.currentAccount());
  readonly activeLobby = this.lobbyFacade.snapshot;
  readonly busy = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly isRegistering = signal(false);
  readonly view = signal<'home' | 'create' | 'profile' | 'lobby'>('home');
  readonly dashboardParties = signal<PartySummary[]>([]);
  private readonly settlementGateway = inject(PARTY_SETTLEMENT_GATEWAY, { optional: true });
  readonly partyNotice = signal<SettlementNotice | null>(null);
  readonly partyUnread = signal(0);
  private readonly noticePartyId = computed(() => {
    const lobby = this.activeLobby();
    return this.settlementMode() === 'closed' && this.view() === 'lobby' && lobby?.party.phase !== 'FINALIZED'
      ? lobby?.party.id : undefined;
  });
  private readonly observePartyNotices = effect(cleanup => {
    const gateway = this.settlementGateway;
    const id = this.noticePartyId();
    this.partyNotice.set(null);
    this.partyUnread.set(0);
    if (!gateway || !id) return;
    const reader = observeSettlementSnapshots(() => gateway.notices(id), notices => {
      const unread = notices.filter(notice => !notice.readAt);
      this.partyUnread.set(unread.length);
      this.partyNotice.set(unread[0] ?? null);
    }, () => {});
    const unsubscribe = gateway.observe(id, reader.refresh, () => {});
    cleanup(() => { reader.stop(); unsubscribe(); });
  });
  readonly settlementMode = signal<'closed' | 'view' | 'finalize'>('closed');
  readonly formatSettlementMoney = exactMoney;
  finalParties() {
    return this.dashboardParties().filter(p => p.phase === 'FINALIZED')
      .sort((a,b) => (b.finalizedAt ?? '').localeCompare(a.finalizedAt ?? ''));
  }
  activeParties() {
    return this.dashboardParties().filter(p => p.phase !== 'FINALIZED');
  }
  settlementClosed() { void this.loadDashboard(); }
  settlementNoticeLabel(notice: SettlementNotice, lobby: LobbySnapshot) {
    const actor = lobby.participants.find(person => person.accountId === notice.actorId)?.displayName;
    const kind: Record<SettlementNotice['kind'], string> = {
      received: 'Oferta recibida', accepted: 'Aceptación registrada', pending: 'Pendiente',
      confirmed: 'Cobertura confirmada', rejected: 'Oferta rechazada', cancelled: 'Oferta cancelada',
      expired: 'Oferta caducada', adjusted: 'Cobertura ajustada',
    };
    return { kind: kind[notice.kind], actor, amount: exactMoney(notice.cents, lobby.party.currencyCode) };
  }
  readonly dashboardLoading = signal(false);
  readonly displayName = signal('');
  readonly email = signal('');
  readonly password = signal('');
  readonly eventName = signal('');
  readonly currencyCode = signal('USD');
  readonly eventDate = signal(localDateInputValue());
  readonly eventTime = signal('');
  readonly description = signal('');
  readonly roomCode = signal('');
  readonly formErrors = signal<Record<string, string>>({});
  readonly joinLink = signal('');
  readonly isDemoMode = !SupabaseAuthAdapter.configured;
  readonly authModeLabel = this.isDemoMode
    ? 'Modo demo local: la cuenta y las salas se guardan en este navegador.'
    : 'Conexion segura con Supabase.';

  ngOnInit(): void {
    const tab = this.route.snapshot.queryParamMap.get('tab');
    if (tab === 'home' || tab === 'create' || tab === 'profile') this.view.set(tab);
    const code = this.route.snapshot.paramMap.get('roomCode');
    if (code) {
      this.roomCode.set(code);
      this.view.set('create');
    }
    const partyId = this.route.snapshot.paramMap.get('partyId');
    if (partyId && this.account()) this.loadLobby(partyId);
    else if (this.account() && this.account()?.displayName) void this.loadDashboard();
  }

  ngOnDestroy(): void {
    this.lobbyFacade.dispose();
  }

  async submitAuth(): Promise<void> {
    this.error.set('');
    this.success.set('');
    this.busy.set(true);
    try {
      const profile = this.isRegistering()
        ? await this.auth.signUpWithEmail(this.email(), this.password(), this.displayName())
        : await this.auth.signInWithEmail(this.email(), this.password());
      this.account.set(profile);
      this.password.set('');
      const partyId = this.route.snapshot.paramMap.get('partyId');
      const pendingCode = this.roomCode().trim();
      const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
      if (partyId) await this.loadLobby(partyId);
      else if (pendingCode) await this.joinRoom();
      else if (returnUrl) await this.router.navigateByUrl(returnUrl);
      else {
        this.view.set('home');
        await this.loadDashboard();
      }
    } catch (error) {
      this.showError(error, 'No pudimos iniciar sesion.');
    } finally {
      this.busy.set(false);
    }
  }

  async continueWith(provider: AuthProvider): Promise<void> {
    this.error.set('');
    this.busy.set(true);
    try {
      const name =
        this.displayName().trim() ||
        (provider === 'google' ? 'Invitado Google' : 'Invitado Facebook');
      const profile = await this.auth.signInWithProvider(provider, name);
      this.account.set(profile);
      const partyId = this.route.snapshot.paramMap.get('partyId');
      if (partyId) await this.loadLobby(partyId);
      else if (this.roomCode().trim()) await this.joinRoom();
      else {
        this.view.set('home');
        await this.loadDashboard();
      }
    } catch (error) {
      this.showError(error, 'No pudimos crear la cuenta demo.');
    } finally {
      this.busy.set(false);
    }
  }

  async completeProfile(): Promise<void> {
    this.error.set('');
    const updated = await this.auth.updateDisplayName(this.displayName());
    this.account.set(updated);
    const partyId = this.route.snapshot.paramMap.get('partyId');
    if (partyId) await this.loadLobby(partyId);
    else if (this.roomCode().trim()) await this.joinRoom();
    else {
      this.view.set('home');
      await this.loadDashboard();
    }
  }
  async createParty(): Promise<void> {
    this.error.set('');
    this.success.set('');
    const errors = validateCreateParty({
      name: this.eventName(),
      currencyCode: this.currencyCode(),
      startsAt: `${this.eventDate()}T${this.eventTime() || '00:00'}`,
      description: this.description(),
    });
    this.formErrors.set(errors);
    if (Object.keys(errors).length) return;
    const profile = this.account();
    if (!profile) {
      this.error.set('Inicia sesion para crear una salida.');
      return;
    }
    if (!profile.displayName) {
      this.error.set('Completa tu nombre de perfil para continuar.');
      return;
    }
    this.busy.set(true);
    try {
      const snapshot = await this.createPartyUseCase.execute({
        name: this.eventName(),
        currencyCode: this.currencyCode(),
        startsAt: `${this.eventDate()}T${this.eventTime() || '00:00'}`,
        description: this.description(),
      });
      this.setLobby(snapshot);
      await this.router.navigate(['/party', snapshot.party.id]);
    } catch (error) {
      this.showError(error, 'No se pudo crear la salida.');
    } finally {
      this.busy.set(false);
    }
  }

  async joinRoom(): Promise<void> {
    this.error.set('');
    const codeError = validateRoomCode(this.roomCode());
    if (codeError) {
      this.error.set(codeError);
      return;
    }
    const profile = this.account();
    if (!profile) {
      this.error.set('Inicia sesion para unirte a una salida.');
      return;
    }
    if (!profile.displayName || validateDisplayName(profile.displayName)) {
      this.error.set('Completa tu nombre de perfil antes de unirte.');
      return;
    }
    this.busy.set(true);
    try {
      const snapshot = await this.joinPartyUseCase.execute(this.roomCode().trim());
      this.setLobby(snapshot);
      await this.router.navigate(['/party', snapshot.party.id]);
    } catch (error) {
      this.showError(error, 'No se pudo encontrar la salida.');
    } finally {
      this.busy.set(false);
    }
  }

  async closeEntry(): Promise<void> {
    const profile = this.account();
    const lobby = this.activeLobby();
    if (!profile || !lobby) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.closeEntryUseCase.execute(lobby.party.id);
      await this.refreshLobby();
    } catch (error) {
      this.showError(error, 'No pudimos cerrar el ingreso.');
    } finally {
      this.busy.set(false);
    }
  }

  signOut(): void {
    this.lobbyFacade.dispose();
    this.auth.signOut();
    this.account.set(null);
    this.activeLobby.set(null);
    this.roomCode.set('');
    void this.router.navigate(['/']);
  }

  shareLink(): string {
    return this.joinLink();
  }
  async shareInvitation(): Promise<void> {
    const lobby = this.activeLobby();
    if (!lobby) return;
    const message = `Join ${lobby.party.name} on Panitas: ${this.joinLink()}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: lobby.party.name, text: message, url: this.joinLink() });
        this.success.set('Invitacion compartida.');
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(message);
      this.success.set('Invitacion copiada.');
    } catch {
      this.error.set('No se pudo compartir. Copia el enlace de invitacion.');
    }
  }
  async selectView(view: 'home' | 'create' | 'profile'): Promise<void> {
    this.error.set('');
    this.success.set('');
    this.view.set(view);
    if (this.activeLobby()) {
      if (view === 'create') this.roomCode.set('');
      this.lobbyFacade.dispose();
      this.activeLobby.set(null);
      await this.router.navigate(['/'], { queryParams: { tab: view } });
    }
    this.settlementMode.set('closed');
    if (view !== 'create') await this.loadDashboard();
  }
  isAllDay(value: string): boolean {
    const date = new Date(value);
    return date.getHours() === 0 && date.getMinutes() === 0;
  }
  activePartyCount(): number {
    return this.dashboardParties().filter((party) => party.phase === 'LOBBY_OPEN').length;
  }
  private async loadDashboard(): Promise<void> {
    const account = this.account();
    if (!account) return;
    this.dashboardLoading.set(true);
    try {
      this.dashboardParties.set(await this.partyGateway.listMine(account.id));
    } catch {
      this.dashboardParties.set([]);
    } finally {
      this.dashboardLoading.set(false);
    }
  }
  isHost(): boolean {
    return this.account()?.id === this.activeLobby()?.party.ownerId;
  }
  initials(name: string): string {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase();
  }
  qrValue(): string {
    return `${window.location.origin}/join/${this.activeLobby()?.party.roomCode ?? ''}`;
  }

  private async loadLobby(partyId: string): Promise<void> {
    const snapshot = await this.lobbyFacade.open(partyId).catch(() => null);
    if (!snapshot) {
      this.error.set('No encontramos esta salida en este navegador.');
      return;
    }
    this.setLobby(snapshot);
  }

  private setLobby(snapshot: LobbySnapshot): void {
    this.lobbyFacade.start(snapshot);
    this.view.set('lobby');
    this.roomCode.set(snapshot.party.roomCode);
    this.joinLink.set(`${window.location.origin}/join/${snapshot.party.roomCode}`);
  }

  private async refreshLobby(): Promise<void> {
    const id = this.activeLobby()?.party.id;
    if (!id) return;
    await this.lobbyFacade.refresh();
  }

  private showError(error: unknown, fallback: string): void {
    this.error.set(
      error instanceof PartyError || error instanceof Error ? error.message : fallback,
    );
  }
}
