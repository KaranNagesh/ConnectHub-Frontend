import { Component, signal, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink, Router } from '@angular/router';
import { ApiService } from '../../services/api.service';
import {
  validateFullName, validateUsername, validateEmail, validatePhone,
  isPasswordValid, passwordStrength, passwordChecks,
  capitalizeFullName, normalizeUsername, normalizePhone, PasswordStrength
} from '../../utils/validators';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './register.component.html',
  styleUrl: './auth-styles.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegisterComponent {
  private api = inject(ApiService);
  private router = inject(Router);

  step = signal<'form'>('form');
  loading = signal(false);
  error = signal('');
  fieldErrors = signal<Record<string, string>>({});

  fullName = '';
  username = '';
  email = '';
  password = '';
  confirmPassword = '';
  phone = '';
  showPw = signal(false);
  showConfirmPw = signal(false);

  get strength(): PasswordStrength { return passwordStrength(this.password); }
  get checks() { return passwordChecks(this.password); }
  get checksArray() {
    return [
      { key: 'length', label: '8+ characters', ok: this.checks.length },
      { key: 'upper', label: 'Uppercase letter', ok: this.checks.upper },
      { key: 'lower', label: 'Lowercase letter', ok: this.checks.lower },
      { key: 'digit', label: 'Number', ok: this.checks.digit },
      { key: 'symbol', label: 'Symbol', ok: this.checks.symbol },
    ];
  }

  onFullNameInput(v: string) { this.fullName = capitalizeFullName(v); }
  onUsernameInput(v: string) { this.username = normalizeUsername(v); }
  onPhoneInput(v: string) { this.phone = normalizePhone(v); }

  validate(): boolean {
    const errs: Record<string, string> = {};
    const fn = validateFullName(this.fullName); if (fn) errs['fullName'] = fn;
    const un = validateUsername(this.username); if (un) errs['username'] = un;
    const em = validateEmail(this.email); if (em) errs['email'] = em;
    if (!isPasswordValid(this.password)) errs['password'] = 'Password does not meet requirements';
    if (this.password !== this.confirmPassword) errs['confirmPassword'] = 'Passwords do not match';
    this.fieldErrors.set(errs);
    return Object.keys(errs).length === 0;
  }

  async register() {
    if (!this.validate()) return;
    this.loading.set(true); this.error.set('');
    try {
      await this.api.register({
        fullName: this.fullName,
        username: this.username,
        email: this.email,
        password: this.password,
        phoneNumber: this.phone ? '+91' + this.phone : undefined,
      });
      this.router.navigate(['/verify-email'], { queryParams: { email: this.email } });
    } catch (e: any) {
      this.error.set(e.message || 'Registration failed');
    } finally { this.loading.set(false); }
  }
}
