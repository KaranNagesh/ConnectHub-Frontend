import { Component, OnInit, OnDestroy, signal, inject, effect, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink, Router } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import {
  validateEmail, validatePhone, normalizePhone, normalizeUsername, maskEmail, maskPhone
} from '../../utils/validators';

type LoginMethod = 'email' | 'phone' | 'password';

const OAUTH2_BASE = '';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './login.component.html',
  styleUrl: './auth-styles.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginComponent implements OnInit, OnDestroy {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private router = inject(Router);

  method = signal<LoginMethod>('password');
  error = signal('');
  loading = signal(false);

  // Email OTP
  email = '';
  emailOtpSent = signal(false);
  emailOtp = '';
  emailCooldown = signal(0);

  // Phone OTP
  phone = '';
  phoneOtpSent = signal(false);
  phoneOtp = '';
  phoneCooldown = signal(0);

  // Password
  identifier = '';
  password = '';
  showPw = signal(false);

  private emailTimer: any;
  private phoneTimer: any;

  readonly METHODS: { id: LoginMethod; label: string; icon: string }[] = [
    { id: 'email', label: 'Email', icon: '✉' },
    { id: 'phone', label: 'Phone', icon: '📱' },
    { id: 'password', label: 'Password', icon: '🔒' },
  ];

  ngOnInit() {}

  ngOnDestroy() {
    clearInterval(this.emailTimer);
    clearInterval(this.phoneTimer);
  }

  setMethod(m: LoginMethod) {
    this.method.set(m);
    this.error.set('');
  }

  onEmailOtpChange(val: string) {
    this.emailOtp = val;
    if (val.length === 6) this.verifyEmailOtp();
  }

  onPhoneOtpChange(val: string) {
    this.phoneOtp = val;
    if (val.length === 6) this.verifyPhoneOtp();
  }

  startEmailCooldown() {
    this.emailCooldown.set(45);
    clearInterval(this.emailTimer);
    this.emailTimer = setInterval(() => {
      const v = this.emailCooldown() - 1;
      this.emailCooldown.set(v);
      if (v <= 0) clearInterval(this.emailTimer);
    }, 1000);
  }

  startPhoneCooldown() {
    this.phoneCooldown.set(45);
    clearInterval(this.phoneTimer);
    this.phoneTimer = setInterval(() => {
      const v = this.phoneCooldown() - 1;
      this.phoneCooldown.set(v);
      if (v <= 0) clearInterval(this.phoneTimer);
    }, 1000);
  }

  async sendEmailOtp() {
    const err = validateEmail(this.email);
    if (err) { this.error.set(err); return; }
    this.loading.set(true); this.error.set('');
    try {
      await this.api.requestEmailLoginOtp(this.email);
      this.emailOtpSent.set(true);
      this.startEmailCooldown();
    } catch (e: any) {
      if (e.message?.toLowerCase().includes('not verified')) {
        await this.api.resendOtp(this.email);
        this.router.navigate(['/verify-email'], { queryParams: { email: this.email } });
      } else {
        this.error.set(e.message || 'Failed to send OTP');
      }
    } finally { this.loading.set(false); }
  }

  async verifyEmailOtp() {
    if (this.emailOtp.length !== 6) return;
    this.loading.set(true); this.error.set('');
    try {
      const data = await this.api.loginWithEmailOtp(this.email, this.emailOtp);
      this.saveAuth(data);
    } catch (e: any) {
      this.error.set(e.message || 'Invalid OTP');
      this.emailOtp = '';
    } finally { this.loading.set(false); }
  }

  async sendPhoneOtp() {
    const err = validatePhone(this.phone);
    if (err) { this.error.set(err); return; }
    this.loading.set(true); this.error.set('');
    try {
      await this.api.requestPhoneLoginOtp('+91' + this.phone);
      this.phoneOtpSent.set(true);
      this.startPhoneCooldown();
    } catch (e: any) {
      this.error.set(e.message || 'Failed to send OTP');
    } finally { this.loading.set(false); }
  }

  async verifyPhoneOtp() {
    if (this.phoneOtp.length !== 6) return;
    this.loading.set(true); this.error.set('');
    try {
      const data = await this.api.loginWithPhoneOtp('+91' + this.phone, this.phoneOtp);
      this.saveAuth(data);
    } catch (e: any) {
      this.error.set(e.message || 'Invalid OTP');
      this.phoneOtp = '';
    } finally { this.loading.set(false); }
  }

  async loginWithPassword() {
    if (!this.identifier || !this.password) { this.error.set('Please enter your credentials'); return; }
    this.loading.set(true); this.error.set('');
    try {
      const isEmail = this.identifier.includes('@');
      const payload = isEmail
        ? { email: this.identifier, password: this.password }
        : { username: this.identifier, email: this.identifier, password: this.password };
      const data = await this.api.login(payload);
      this.saveAuth(data);
    } catch (e: any) {
      this.error.set(e.message || 'Login failed');
    } finally { this.loading.set(false); }
  }

  async loginAsGuest() {
    this.loading.set(true); this.error.set('');
    try {
      const data = await this.api.loginAsGuest();
      this.saveAuth(data);
    } catch (e: any) {
      this.error.set(e.message || 'Guest login failed');
    } finally { this.loading.set(false); }
  }

  saveAuth(data: any) {
    this.auth.setAuth(data.accessToken, data.refreshToken, data.user);
    this.router.navigate(['/chat']);
  }

  loginWithGoogle() {
    window.location.href = OAUTH2_BASE + '/oauth2/authorization/google';
  }

  loginWithGithub() {
    window.location.href = OAUTH2_BASE + '/oauth2/authorization/github';
  }

  normalizePhone(v: string) { this.phone = normalizePhone(v); }
  normalizeUsername(v: string) { this.identifier = normalizeUsername(v); }
  get maskedEmail() { return maskEmail(this.email); }
  get maskedPhone() { return maskPhone(this.phone); }
}
