import { Component, OnInit, computed, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { CONNECTHUB_PLANS, PaymentService, Plan, Subscription } from '../../services/payment.service';
import { AuthService } from '../../services/auth.service';
import { ApiService } from '../../services/api.service';
import { ToastService } from '../../services/toast.service';

@Component({
  selector: 'app-billing-page',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './billing-page.component.html',
  styleUrl: './billing-page.css',
})
export class BillingPageComponent implements OnInit {
  private router = inject(Router);
  readonly paymentService = inject(PaymentService);
  private auth = inject(AuthService);
  private api = inject(ApiService);
  private toast = inject(ToastService);

  payments = signal<any[]>([]);
  loading = signal(true);
  upgradePlanId = signal<string | null>(null);
  cancelLoading = signal(false);
  readonly actionBusy = computed(() => this.paymentService.loading() || this.upgradePlanId() !== null);
  private readonly fallbackSubscription: Subscription = { plan: 'FREE', status: 'ACTIVE' };

  get plans() {
    const plans = this.paymentService.plans();
    return Array.isArray(plans) && plans.length > 0 ? plans : CONNECTHUB_PLANS;
  }
  get subscription() { return this.paymentService.subscription() || this.fallbackSubscription; }
  get billingError() { return this.paymentService.error(); }
  get isProUser() { return this.paymentService.hasProSubscription; }
  get status() { return (this.subscription?.status || 'ACTIVE').toUpperCase(); }
  get planName() {
    if (['CANCELLED', 'EXPIRED', 'PENDING', 'CREATED', 'AUTHORIZED'].includes(this.status)) return 'FREE';
    return (this.subscription?.plan || 'FREE').toUpperCase();
  }
  get user() { return this.auth.user(); }
  get activePlan() {
    return this.plans.find(plan => plan.name.toUpperCase() === this.planName)
      || this.plans.find(plan => plan.name.toUpperCase() === 'FREE')
      || this.plans[0];
  }
  get proPlan() {
    return this.plans.find(plan => plan.name.toUpperCase() === 'PRO' && plan.price > 0)
      || this.plans.find(plan => plan.price > 0);
  }
  get paymentRows() {
    const rows = this.payments();
    if (rows.length > 0) return rows;
    const sub = this.subscription;
    const plan = this.proPlan;
    if (sub?.razorpaySubId && (sub.plan || '').toUpperCase() !== 'FREE'
        && ['PENDING', 'ACTIVE', 'CREATED', 'AUTHORIZED'].includes(this.status)) {
      return [{
        id: `subscription-${sub.razorpaySubId}`,
        createdAt: sub.startDate || sub.createdAt,
        amount: plan?.price ?? 0,
        currency: plan?.currency || 'INR',
        status: this.status === 'ACTIVE' ? 'AWAITING RECEIPT' : this.status,
        razorpayPaymentId: sub.razorpaySubId,
      }];
    }
    return [];
  }
  get renewalText() {
    const sub = this.subscription;
    if (['CANCELLED', 'EXPIRED'].includes(this.status)) {
      return sub?.endDate ? this.formatDate(sub.endDate) : 'Ended';
    }
    if (['PENDING', 'CREATED', 'AUTHORIZED'].includes(this.status)) return 'After payment';
    if (!this.isProUser) return 'No billing cycle';
    if (sub?.endDate) return this.formatDate(sub.endDate);
    const start = sub?.startDate || sub?.createdAt;
    if (start && this.activePlan?.interval === 'month') {
      const next = this.addMonths(start, 1);
      if (next) return this.formatDate(next);
    }
    return 'Active';
  }

  ngOnInit() {
    this.loadBilling();
  }

  async loadBilling() {
    this.loading.set(true);
    const work = Promise.allSettled([
      this.paymentService.fetchCheckoutConfig(),
      this.paymentService.fetchSubscription(),
      this.fetchPayments(),
    ]);
    work.finally(() => this.loading.set(false));
    await Promise.race([work, this.delay(3000)]);
    this.loading.set(false);
  }

  async fetchPayments() {
    try {
      const data = await this.api.getPaymentHistory();
      this.payments.set(Array.isArray(data) ? data : data?.payments || data?.content || data?.data || []);
    } catch {
      if (this.payments().length === 0) this.payments.set([]);
    }
  }

  async handleMainUpgrade() {
    if (!this.proPlan) return;
    await this.handleUpgrade(this.proPlan);
  }

  async handleUpgrade(plan: Plan) {
    if (!plan || plan.price <= 0 || this.isCurrentPlan(plan)) return;
    const previousPaymentCount = this.payments().length;
    this.upgradePlanId.set(plan.planId);
    try {
      await this.paymentService.openRazorpayCheckout(plan.planId);
      await this.refreshBillingAfterCheckout(previousPaymentCount);
    } catch (e: any) {
      if (e?.message !== 'Payment cancelled') {
        this.toast.addToast(e?.message || 'Failed to open payment checkout', 'danger');
      }
    } finally {
      this.upgradePlanId.set(null);
    }
  }

  async cancelSubscription() {
    const sub = this.subscription;
    if (!sub?.razorpaySubId) {
      this.toast.addToast('No active subscription to cancel', 'warning');
      return;
    }
    if (!confirm('Cancel your Pro subscription now?')) return;

    this.cancelLoading.set(true);
    try {
      await this.api.cancelSubscription(sub.razorpaySubId);
      await Promise.allSettled([
        this.paymentService.fetchSubscription(),
        this.fetchPayments(),
      ]);
      this.toast.addToast('Subscription cancelled', 'success');
    } catch (e: any) {
      this.toast.addToast(e?.message || 'Failed to cancel subscription', 'danger');
    } finally {
      this.cancelLoading.set(false);
    }
  }

  isCurrentPlan(plan: Plan): boolean {
    const current = this.planName;
    return current === plan.name.toUpperCase() || (current === 'FREE' && plan.price === 0);
  }

  planButtonLabel(plan: Plan): string {
    if (this.isCurrentPlan(plan)) return plan.price > 0 ? 'Pro plan active' : 'Free plan active';
    if (this.upgradePlanId() === plan.planId) return 'Opening checkout';
    if (plan.price > 0 && ['PENDING', 'CREATED', 'AUTHORIZED'].includes(this.status)) return 'Try payment again';
    return plan.price > 0 ? 'Upgrade to Pro' : 'Subscribe';
  }

  formatPlanPrice(plan?: Plan): string {
    if (!plan) return 'INR 0';
    return this.formatMoney(plan.price, plan.currency || 'INR', 0);
  }

  formatMoney(amount: unknown, currency = 'INR', minimumFractionDigits = 0): string {
    const value = Number(amount);
    if (!Number.isFinite(value)) return 'INR 0';
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      minimumFractionDigits,
      maximumFractionDigits: value % 1 === 0 ? minimumFractionDigits : 2,
    }).format(value);
  }

  formatDate(value?: string | null): string {
    if (!value) return 'Not scheduled';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Not scheduled';
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date);
  }

  statusClass(status?: string): string {
    const normalized = (status || '').toUpperCase();
    if (['ACTIVE', 'CAPTURED', 'PAID', 'SUCCESS'].includes(normalized)) return 'success';
    if (['PENDING', 'CREATED', 'AUTHORIZED', 'AWAITING RECEIPT'].includes(normalized)) return 'pending';
    if (['FAILED', 'CANCELLED', 'EXPIRED'].includes(normalized)) return 'danger';
    return 'neutral';
  }

  paymentTrackBy(payment: any): string {
    return String(payment?.id || payment?.razorpayPaymentId || payment?.createdAt);
  }

  private async refreshBillingAfterCheckout(previousPaymentCount: number) {
    for (let attempt = 0; attempt < 8; attempt++) {
      await Promise.allSettled([
        this.paymentService.fetchSubscription(),
        this.fetchPayments(),
      ]);
      if (this.payments().length > previousPaymentCount) return;
      if (attempt >= 3 && this.isProUser) return;
      await this.delay(1500);
    }
  }

  private addMonths(value: string, months: number): string | null {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    date.setMonth(date.getMonth() + months);
    return date.toISOString();
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  goBack() { this.router.navigate(['/chat']); }
}
