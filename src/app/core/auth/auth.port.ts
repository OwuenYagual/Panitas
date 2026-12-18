import { AuthProvider } from './auth-provider';
import { AccountProfile } from './account-profile.model';

export interface AuthPort {
  currentAccount(): AccountProfile | null;
  signUpWithEmail(email: string, password: string, displayName: string): Promise<AccountProfile>;
  signInWithEmail(email: string, password: string): Promise<AccountProfile>;
  signInWithProvider(provider: AuthProvider, displayName: string): Promise<AccountProfile>;
  signOut(): void;
  updateDisplayName(displayName: string): Promise<AccountProfile>;
}
