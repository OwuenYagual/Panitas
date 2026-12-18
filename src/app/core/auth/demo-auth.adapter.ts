import { Injectable } from '@angular/core';
import { AccountProfile } from './account-profile.model';
import { AuthProvider } from './auth-provider';
import { PartyError } from '../../features/party/domain/party.model';
import { validateDisplayName } from '../../features/party/domain/party.validation';
import { AuthPort } from './auth.port';

const USERS_KEY = 'panitas.demo.users.v1';
const SESSION_KEY = 'panitas.demo.session.v1';
interface StoredUser extends AccountProfile {
  passwordDigest: string;
  salt: string;
}

@Injectable({ providedIn: 'root' })
export class DemoAuthAdapter implements AuthPort {
  private readonly channel =
    typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('panitas-auth');

  currentAccount(): AccountProfile | null {
    const id = this.readSession();
    return id ? (this.users().find((user) => user.id === id) ?? null) : null;
  }

  async signUpWithEmail(
    email: string,
    password: string,
    displayName: string,
  ): Promise<AccountProfile> {
    const normalizedEmail = email.trim().toLowerCase();
    const nameError = validateDisplayName(displayName);
    if (nameError) throw new PartyError('PROFILE_INCOMPLETE', nameError);
    if (!normalizedEmail.includes('@') || password.length < 8)
      throw new Error('Revisa el correo y usa una contraseña de al menos 8 caracteres.');
    const users = this.users();
    if (users.some((user) => user.email === normalizedEmail))
      throw new PartyError('EMAIL_IN_USE', 'Ya existe una cuenta con ese correo.');
    const salt = crypto.randomUUID();
    const user: StoredUser = {
      id: crypto.randomUUID(),
      email: normalizedEmail,
      displayName: displayName.trim(),
      salt,
      passwordDigest: await this.digest(password, salt),
    };
    this.saveUsers([...users, user]);
    this.setSession(user.id);
    return this.publicProfile(user);
  }

  async signInWithEmail(email: string, password: string): Promise<AccountProfile> {
    const user = this.users().find((candidate) => candidate.email === email.trim().toLowerCase());
    if (!user || user.passwordDigest !== (await this.digest(password, user.salt))) {
      throw new PartyError('INVALID_CREDENTIALS', 'Correo o contraseña incorrectos.');
    }
    this.setSession(user.id);
    return this.publicProfile(user);
  }

  async signInWithProvider(provider: AuthProvider, displayName: string): Promise<AccountProfile> {
    const email = `demo-${provider}@panitas.local`;
    const existing = this.users().find((user) => user.email === email);
    if (existing) {
      this.setSession(existing.id);
      return this.publicProfile(existing);
    }
    const user: StoredUser = {
      id: crypto.randomUUID(),
      email,
      displayName: displayName.trim(),
      salt: crypto.randomUUID(),
      passwordDigest: '',
    };
    this.saveUsers([...this.users(), user]);
    this.setSession(user.id);
    return this.publicProfile(user);
  }

  signOut(): void {
    localStorage.removeItem(SESSION_KEY);
    this.channel?.postMessage({ type: 'sign-out' });
  }

  async updateDisplayName(displayName: string): Promise<AccountProfile> {
    const current = this.currentAccount();
    const error = validateDisplayName(displayName);
    if (!current) throw new PartyError('UNAUTHENTICATED', 'Inicia sesión para continuar.');
    if (error) throw new PartyError('PROFILE_INCOMPLETE', error);
    const next = this.users().map((user) =>
      user.id === current.id ? { ...user, displayName: displayName.trim() } : user,
    );
    this.saveUsers(next);
    return this.currentAccount()!;
  }

  private readSession(): string | null {
    try {
      return localStorage.getItem(SESSION_KEY);
    } catch {
      return null;
    }
  }
  private setSession(id: string): void {
    localStorage.setItem(SESSION_KEY, id);
    this.channel?.postMessage({ type: 'sign-in', id });
  }
  private users(): StoredUser[] {
    try {
      return JSON.parse(localStorage.getItem(USERS_KEY) ?? '[]') as StoredUser[];
    } catch {
      return [];
    }
  }
  private saveUsers(users: StoredUser[]): void {
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
  }
  private publicProfile(user: StoredUser): AccountProfile {
    return { id: user.id, email: user.email, displayName: user.displayName };
  }
  private async digest(password: string, salt: string): Promise<string> {
    const bytes = new TextEncoder().encode(`${salt}:${password}`);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(
      '',
    );
  }
}
