import { Component, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink, Router } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { isPasswordValid, passwordStrength, passwordChecks, validateEmail } from '../../utils/validators';

type Step = 'email' | 'otp' | 'reset' | 'done';

@Component({
  selector: 'app-forgot-password',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './forgot-password.component.html',
  styleUrl: './auth-styles.css',
})
export class ForgotPasswordComponent {
  private api = inject(ApiService);
  private router = inject(Router);

  step = signal<Step>('email');
  loading = signal(false);
  error = signal('');

  email = '';
  otp = '';
  resetToken = '';
  newPassword = '';
  confirmPassword = '';
  showPw = signal(false);
  cooldown = signal(0);
  private cooldownTimer: any;

  get strength() { return passwordStrength(this.newPassword); }
  get checks() { return passwordChecks(this.newPassword); }

  onOtpChange(v: string) {
    this.otp = v;
    if (v.length === 6) this.verifyOtp();
  }

  async sendOtp() {
    const err = validateEmail(this.email);
    if (err) { this.error.set(err); return; }
    this.loading.set(true); this.error.set('');
    try {
      await this.api.forgotPassword(this.email);
      this.step.set('otp');
      this.startCooldown();
    } catch (e: any) {
      this.error.set(e.message || 'Failed to send reset code');
    } finally { this.loading.set(false); }
  }

  async verifyOtp() {
    if (this.otp.length !== 6) return;
    this.loading.set(true); this.error.set('');
    try {
      const res: any = await this.api.verifyResetOtp({ email: this.email, otp: this.otp });
      this.resetToken = res?.data || res?.resetToken || '';
      if (!this.resetToken) throw new Error('Reset token was not returned by the server');
      this.step.set('reset');
    } catch (e: any) {
      this.error.set(e.message || 'Invalid OTP');
      this.otp = '';
    } finally { this.loading.set(false); }
  }

  async resetPassword() {
    if (!isPasswordValid(this.newPassword)) { this.error.set('Password does not meet requirements'); return; }
    if (this.newPassword !== this.confirmPassword) { this.error.set('Passwords do not match'); return; }
    this.loading.set(true); this.error.set('');
    try {
      await this.api.resetPassword({ resetToken: this.resetToken, newPassword: this.newPassword });
      this.step.set('done');
    } catch (e: any) {
      this.error.set(e.message || 'Failed to reset password');
    } finally { this.loading.set(false); }
  }

  startCooldown() {
    this.cooldown.set(60);
    clearInterval(this.cooldownTimer);
    this.cooldownTimer = setInterval(() => {
      const v = this.cooldown() - 1;
      this.cooldown.set(v);
      if (v <= 0) clearInterval(this.cooldownTimer);
    }, 1000);
  }
}
