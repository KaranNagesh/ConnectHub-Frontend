import { Injectable, signal, inject } from '@angular/core';
import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { ToastService } from './toast.service';
import { environment } from '../../environments/environment';

export interface Plan {
  planId: string;
  name: string;
  price: number;
  currency: string;
  interval: string;
  description: string;
  features: string[];
  recommended?: boolean;
}

const DEFAULT_SUBSCRIPTION: Subscription = {
  plan: 'FREE',
  status: 'ACTIVE',
};

export interface Subscription {
  id?: number;
  userId?: number;
  plan: string;
  status: string;
  razorpaySubId?: string;
  startDate?: string;
  endDate?: string;
  createdAt?: string;
}

export interface CheckoutConfig {
  razorpayKeyId: string;
  plans: Plan[];
}

interface RazorpaySubscriptionResponse {
  razorpay_payment_id?: string;
  razorpay_subscription_id?: string;
  razorpay_signature?: string;
}

interface RazorpayPaymentFailedResponse {
  error?: {
    code?: string;
    description?: string;
    reason?: string;
    source?: string;
    step?: string;
    metadata?: Record<string, unknown>;
  };
}

export const CONNECTHUB_PLANS: Plan[] = [
  {
    planId: 'plan_free',
    name: 'Free',
    price: 0,
    currency: 'INR',
    interval: 'forever',
    description: 'For trying ConnectHub with core chat limits.',
    features: [
      '5 messages per minute',
      '5 MB file uploads',
      'Up to 3 group rooms',
      'Standard support',
    ],
  },
  {
    planId: 'plan_SmRh2Cr3drwzsB',
    name: 'Pro',
    price: 199,
    currency: 'INR',
    interval: 'month',
    description: 'For active teams that need higher limits and faster workflows.',
    recommended: true,
    features: [
      '60 messages per minute',
      '50 MB file uploads',
      'Unlimited rooms',
      'Priority support',
      'Message search',
      'Media gallery',
    ],
  },
];

@Injectable({ providedIn: 'root' })
export class PaymentService {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);

  private _subscription = signal<Subscription | null>(DEFAULT_SUBSCRIPTION);
  private _plans = signal<Plan[]>(CONNECTHUB_PLANS);
  private _upgradeModalOpen = signal(false);
  private _loading = signal(false);
  private _error = signal<string | null>(null);
  private razorpayKeyId = environment.razorpayKeyId;

  readonly subscription = this._subscription.asReadonly();
  readonly plans = this._plans.asReadonly();
  readonly upgradeModalOpen = this._upgradeModalOpen.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly error = this._error.asReadonly();

  get checkoutKeyId(): string {
    return this.razorpayKeyId;
  }

  async fetchCheckoutConfig(): Promise<void> {
    try {
      const config = await this.api.getPaymentCheckoutConfig();
      if (config?.razorpayKeyId) {
        this.razorpayKeyId = config.razorpayKeyId;
      }
      const plans = this.normalizePlans(config?.plans);
      if (plans.length > 0) {
        this._plans.set(plans);
      }
      this._error.set(null);
    } catch (e: any) {
      this._plans.set(CONNECTHUB_PLANS);
      this._error.set(e?.message || 'Payment configuration could not be loaded');
    }
  }

  async fetchSubscription(): Promise<void> {
    const user = this.auth.user();
    if (!user) {
      this._subscription.set(DEFAULT_SUBSCRIPTION);
      return;
    }
    try {
      const sub = await this.api.getSubscriptionStatus();
      this._subscription.set(this.normalizeSubscription(sub));
      this._error.set(null);
    } catch (e: any) {
      this._subscription.set(DEFAULT_SUBSCRIPTION);
      this._error.set(e?.message || 'Subscription status could not be loaded');
    }
  }

  get hasProSubscription(): boolean {
    const sub = this._subscription();
    if (!sub) return false;
    const plan = (sub.plan || '').toUpperCase();
    const status = (sub.status || '').toUpperCase();
    return plan !== 'FREE' && !['CANCELLED', 'EXPIRED', 'PENDING', 'CREATED', 'AUTHORIZED'].includes(status);
  }

  openUpgradeModal(): void { this._upgradeModalOpen.set(true); }
  closeUpgradeModal(): void { this._upgradeModalOpen.set(false); }

  async openRazorpayCheckout(planId: string): Promise<void> {
    if (this._loading()) throw new Error('Checkout is already opening');
    if (!planId || planId === 'plan_free') {
      throw new Error('Select a paid plan to start checkout');
    }

    this._loading.set(true);
    this._error.set(null);
    try {
      await this.fetchCheckoutConfig();
      if (!this.razorpayKeyId) {
        throw new Error('Razorpay public key is missing');
      }

      const sub = await this.api.createSubscription(planId);
      const razorpaySubId = sub?.razorpaySubId;
      if (!razorpaySubId) {
        throw new Error('Payment service did not return a Razorpay subscription id');
      }

      await this.loadRazorpayScript();

      await new Promise<void>((resolve, reject) => {
        let settled = false;

        const resolveOnce = () => {
          if (settled) return;
          settled = true;
          resolve();
        };

        const rejectOnce = (error: Error) => {
          if (settled) return;
          settled = true;
          reject(error);
        };

        const rejectAfterSubscriptionRefresh = (error: Error) => {
          if (settled) return;
          settled = true;
          this.fetchSubscription().finally(() => reject(error));
        };

        const options = {
          key: this.razorpayKeyId,
          subscription_id: razorpaySubId,
          name: 'ConnectHub',
          description: 'ConnectHub Pro Subscription',
          prefill: {
            email: this.auth.user()?.email || '',
            name: this.auth.user()?.fullName || this.auth.user()?.username || '',
          },
          theme: { color: '#FF8E72' },
          handler: async (response: RazorpaySubscriptionResponse) => {
            try {
              await this.confirmCheckoutResponse(response);
              await this.refreshAfterPayment();
              this._upgradeModalOpen.set(false);
              this.toast.addToast('Payment completed. Refreshing billing details.', 'success');
              resolveOnce();
            } catch (err) {
              rejectOnce(this.toError(err, 'Payment confirmation failed'));
            }
          },
          modal: {
            ondismiss: () => {
              rejectAfterSubscriptionRefresh(new Error('Payment cancelled'));
            },
          },
        };

        const rzp = new (window as any).Razorpay(options);
        if (typeof rzp.on === 'function') {
          rzp.on('payment.failed', (response: RazorpayPaymentFailedResponse) => {
            rejectAfterSubscriptionRefresh(new Error(this.paymentFailureMessage(response)));
            if (typeof rzp.close === 'function') {
              try { rzp.close(); } catch {}
            }
          });
        }
        rzp.open();
      });
    } catch (e: any) {
      const message = e?.message || 'Failed to start payment checkout';
      if (message !== 'Payment cancelled') this._error.set(message);
      throw new Error(message);
    } finally {
      this._loading.set(false);
    }
  }

  private async refreshAfterPayment(): Promise<void> {
    await this.api.tryRefresh().catch(() => false);
    for (let attempt = 0; attempt < 8; attempt++) {
      await this.fetchSubscription().catch(() => {});
      if (this.hasProSubscription) return;
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
    throw new Error('Payment is still pending confirmation. Please refresh billing in a moment.');
  }

  private async confirmCheckoutResponse(response: RazorpaySubscriptionResponse): Promise<void> {
    const razorpayPaymentId = response?.razorpay_payment_id;
    const razorpaySubscriptionId = response?.razorpay_subscription_id;
    const razorpaySignature = response?.razorpay_signature;

    if (!razorpayPaymentId || !razorpaySubscriptionId || !razorpaySignature) {
      throw new Error('Payment completed, but Razorpay did not return verification details.');
    }

    const sub = await this.api.confirmSubscriptionPayment({
      razorpayPaymentId,
      razorpaySubscriptionId,
      razorpaySignature,
    });
    this._subscription.set(this.normalizeSubscription(sub));
  }

  private paymentFailureMessage(response?: RazorpayPaymentFailedResponse): string {
    const description = response?.error?.description?.trim();
    const reason = response?.error?.reason?.trim();
    if (description) return description;
    if (reason) return `Payment failed: ${reason}`;
    return 'Payment failed. Please try again.';
  }

  private toError(error: unknown, fallback: string): Error {
    if (error instanceof Error) return error;
    if (typeof error === 'string' && error.trim()) return new Error(error);
    return new Error(fallback);
  }

  private loadRazorpayScript(): Promise<void> {
    return new Promise((resolve, reject) => {
      if ((window as any).Razorpay) {
        resolve();
        return;
      }

      const existing = document.querySelector<HTMLScriptElement>('script[data-razorpay-checkout]');
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error('Razorpay checkout script failed to load')), { once: true });
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.dataset['razorpayCheckout'] = 'true';
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Razorpay checkout script failed to load'));
      document.head.appendChild(script);
    });
  }

  private normalizePlans(plans: any): Plan[] {
    const source = Array.isArray(plans) && plans.length > 0 ? plans : CONNECTHUB_PLANS;
    return source
      .map((plan: any) => ({
        planId: String(plan?.planId || ''),
        name: String(plan?.name || ''),
        price: Number(plan?.price ?? 0),
        currency: String(plan?.currency || 'INR'),
        interval: String(plan?.interval || 'month'),
        description: String(plan?.description || ''),
        features: Array.isArray(plan?.features) ? plan.features.map((f: unknown) => String(f)) : [],
        recommended: Boolean(plan?.recommended),
      }))
      .filter(plan => plan.planId && plan.name);
  }

  private normalizeSubscription(sub: any): Subscription {
    if (!sub || typeof sub !== 'object') return DEFAULT_SUBSCRIPTION;
    return {
      ...sub,
      plan: String(sub.plan || 'FREE').toUpperCase(),
      status: String(sub.status || 'ACTIVE').toUpperCase(),
    };
  }
}
