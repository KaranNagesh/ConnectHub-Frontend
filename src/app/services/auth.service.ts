import { Injectable, signal, computed } from '@angular/core';
import { cleanAvatarUrl } from '../core/avatar-url';

export interface User {
  userId: string;
  username: string;
  email: string;
  fullName?: string;
  avatarUrl?: string;
  bio?: string;
  status?: string;
  role?: string;
  subscriptionTier?: string;
  phoneNumber?: string;
  phoneVerified?: boolean;
  emailVerified?: boolean;
  createdAt?: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private _token = signal<string | null>(localStorage.getItem('accessToken'));
  private _user = signal<User | null>(this.normalizeUser(JSON.parse(localStorage.getItem('user') || 'null')));

  readonly token = this._token.asReadonly();
  readonly user = this._user.asReadonly();
  readonly isLoggedIn = computed(() => !!this._token());

  setAuth(token: string, refreshToken: string, user: User): void {
    const normalized = this.normalizeUser(user);
    localStorage.setItem('accessToken', token);
    localStorage.setItem('refreshToken', refreshToken);
    localStorage.setItem('user', JSON.stringify(normalized));
    this._token.set(token);
    this._user.set(normalized);
  }

  clearAuth(): void {
    localStorage.clear();
    this._token.set(null);
    this._user.set(null);
  }

  updateUser(updates: Partial<User>): void {
    const user = this.normalizeUser({ ...this._user(), ...updates } as User) as User;
    localStorage.setItem('user', JSON.stringify(user));
    this._user.set(user);
  }

  private normalizeUser(user: User | null): User | null {
    if (!user) return null;
    // Normalize userId because the backend returns Integer and the frontend expects string.
    return {
      ...user,
      userId: user.userId != null ? String(user.userId) : user.userId,
      avatarUrl: cleanAvatarUrl(user.avatarUrl),
    };
  }
}
