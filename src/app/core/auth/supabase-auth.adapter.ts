import { Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';
import { AccountProfile } from './account-profile.model';
import { AuthPort } from './auth.port';
import { AuthProvider } from './auth-provider';
import { PartyError } from '../../features/party/domain/party.model';

const SESSION_KEY = 'panitas.supabase.session.v1';
interface SupabaseUser {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
}
interface SupabaseSession {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  expires_in?: number;
  user: SupabaseUser;
}

@Injectable({ providedIn: 'root' })
export class SupabaseAuthAdapter implements AuthPort {
  constructor() {
    this.acceptOAuthCallback();
  }
  static get configured(): boolean {
    return Boolean(environment.supabaseUrl && environment.supabaseAnonKey);
  }

  currentAccount(): AccountProfile | null {
    const session = this.session();
    if (!session) return null;
    return {
      id: session.user.id,
      email: session.user.email ?? '',
      displayName: this.displayName(session.user),
    };
  }

  async signUpWithEmail(
    email: string,
    password: string,
    displayName: string,
  ): Promise<AccountProfile> {
    const response = await this.request<{
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      user: SupabaseUser;
    }>('/auth/v1/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: email.trim(),
        password,
        data: { display_name: displayName.trim() },
      }),
    });
    if (!response.access_token || !response.refresh_token)
      throw new Error('Revisa tu correo para confirmar la cuenta y luego inicia sesión.');
    this.saveSession({
      access_token: response.access_token,
      refresh_token: response.refresh_token,
      expires_at: Date.now() / 1000 + (response.expires_in ?? 3600),
      user: response.user,
    });
    return this.currentAccount()!;
  }

  async signInWithEmail(email: string, password: string): Promise<AccountProfile> {
    const response = await this.request<SupabaseSession>('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim(), password }),
    });
    this.saveSession({
      ...response,
      expires_at: Date.now() / 1000 + (response.expires_in ?? 3600),
    });
    return this.currentAccount()!;
  }

  async signInWithProvider(provider: AuthProvider, displayName: string): Promise<AccountProfile> {
    localStorage.setItem('panitas.pending-profile-name', displayName);
    const redirect = `${window.location.origin}${window.location.pathname}`;
    const url = new URL(`${environment.supabaseUrl}/auth/v1/authorize`);
    url.searchParams.set('provider', provider);
    url.searchParams.set('redirect_to', redirect);
    url.searchParams.set(
      'scopes',
      provider === 'facebook' ? 'email,public_profile' : 'email profile',
    );
    window.location.assign(url.toString());
    return new Promise<AccountProfile>(() => undefined);
  }

  async sessionAccessToken(): Promise<string | null> {
    const session = this.session();
    if (!session) return null;
    if (!session.expires_at || session.expires_at > Date.now() / 1000 + 60)
      return session.access_token;
    try {
      const refreshed = await this.request<SupabaseSession>(
        '/auth/v1/token?grant_type=refresh_token',
        {
          method: 'POST',
          body: JSON.stringify({ refresh_token: session.refresh_token }),
        },
      );
      this.saveSession({
        ...refreshed,
        expires_at: Date.now() / 1000 + (refreshed.expires_in ?? 3600),
      });
      return refreshed.access_token;
    } catch {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
  }
  signOut(): void {
    const session = this.session();
    localStorage.removeItem(SESSION_KEY);
    if (session)
      void this.request('/auth/v1/logout', { method: 'POST' }, session.access_token).catch(
        () => undefined,
      );
  }

  async updateDisplayName(displayName: string): Promise<AccountProfile> {
    const token = await this.sessionAccessToken();
    const session = this.session();
    if (!session || !token)
      throw new PartyError('UNAUTHENTICATED', 'Inicia sesión para continuar.');
    await this.request(
      '/auth/v1/user',
      { method: 'PUT', body: JSON.stringify({ data: { display_name: displayName.trim() } }) },
      token,
    );
    const updated = {
      ...session,
      user: {
        ...session.user,
        user_metadata: { ...session.user.user_metadata, display_name: displayName.trim() },
      },
    };
    this.saveSession(updated);
    return this.currentAccount()!;
  }

  private async request<T = void>(path: string, init: RequestInit, token?: string): Promise<T> {
    const response = await fetch(`${environment.supabaseUrl}${path}`, {
      ...init,
      headers: {
        apikey: environment.supabaseAnonKey,
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });
    const body = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) throw new Error(this.authMessage(body));
    return body as T;
  }

  private authMessage(body: unknown): string {
    if (body && typeof body === 'object' && 'msg' in body && typeof body.msg === 'string')
      return body.msg;
    if (body && typeof body === 'object' && 'message' in body && typeof body.message === 'string')
      return body.message;
    return 'El servicio de cuentas no está disponible. Intenta de nuevo.';
  }
  private session(): SupabaseSession | null {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as SupabaseSession | null;
    } catch {
      return null;
    }
  }
  private saveSession(session: SupabaseSession): void {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }
  private displayName(user: SupabaseUser): string | null {
    const metadata = user.user_metadata ?? {};
    const name = metadata['display_name'] ?? metadata['full_name'] ?? metadata['name'];
    return typeof name === 'string' && name.trim() ? name : null;
  }
  private acceptOAuthCallback(): void {
    if (!window.location.hash.includes('access_token=')) return;
    const params = new URLSearchParams(window.location.hash.slice(1));
    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');
    if (!accessToken || !refreshToken) return;
    try {
      const claims = JSON.parse(atob(accessToken.split('.')[1])) as {
        sub: string;
        email?: string;
        user_metadata?: Record<string, unknown>;
        exp?: number;
      };
      this.saveSession({
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_at: claims.exp,
        user: {
          id: claims.sub,
          email: claims.email,
          user_metadata: {
            ...claims.user_metadata,
            display_name:
              claims.user_metadata?.['display_name'] ??
              localStorage.getItem('panitas.pending-profile-name'),
          },
        },
      });
      localStorage.removeItem('panitas.pending-profile-name');
      history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {
      /* Invalid identity tokens remain unauthenticated. */
    }
  }
}
