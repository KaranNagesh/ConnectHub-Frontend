import { ErrorHandler, Injectable, inject } from '@angular/core';
import { ToastService } from '../services/toast.service';
import { isKnownBenignConsoleMessage } from './clean-console';

@Injectable()
export class AppErrorHandler implements ErrorHandler {
  private toast = inject(ToastService);
  private lastMessage = '';
  private lastShownAt = 0;

  handleError(error: unknown): void {
    if (isKnownBenignConsoleMessage(error)) return;

    const message = this.userMessage(error);
    const now = Date.now();
    if (message === this.lastMessage && now - this.lastShownAt < 2500) return;

    this.lastMessage = message;
    this.lastShownAt = now;
    this.toast.addToast(message, 'danger', 6000);
  }

  private userMessage(error: unknown): string {
    if (error instanceof Error && error.message) return error.message;
    if (typeof error === 'string' && error.trim()) return error;
    return 'Something went wrong. Please try again.';
  }
}
