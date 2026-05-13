import { Component, signal, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink, Router, ActivatedRoute } from '@angular/router';
import { ApiService } from '../../services/api.service';

@Component({
  selector: 'app-verify-email',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './verify-email.component.html',
  styleUrl: './auth-styles.css',
})
export class VerifyEmailComponent implements OnInit {
  private api = inject(ApiService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  email = '';
  otp = '';
  loading = signal(false);
  error = signal('');
  cooldown = signal(0);
  private cooldownTimer: any;

  ngOnInit() {
    this.email = this.route.snapshot.queryParamMap.get('email') || '';
    if (this.email) this.startCooldown();
  }

  onOtpChange(v: string) {
    this.otp = v;
    if (v.length === 6) this.verify();
  }

  async verify() {
    if (this.otp.length !== 6) return;
    this.loading.set(true); this.error.set('');
    try {
      await this.api.verifyOtp({ email: this.email, otp: this.otp });
      this.router.navigate(['/login'], { queryParams: { verified: '1' } });
    } catch (e: any) {
      this.error.set(e.message || 'Invalid OTP');
      this.otp = '';
    } finally { this.loading.set(false); }
  }

  async resend() {
    if (this.cooldown() > 0) return;
    this.loading.set(true);
    try {
      await this.api.resendOtp(this.email);
      this.startCooldown();
    } catch (e: any) {
      this.error.set(e.message || 'Failed');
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
