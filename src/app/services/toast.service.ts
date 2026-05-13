import { Injectable, signal } from '@angular/core';

export type ToastVariant = 'info' | 'success' | 'warning' | 'danger';

export interface Toast {
  id: number;
  message: string;
  variant: ToastVariant;
}

let toastIdGen = 0;

@Injectable({ providedIn: 'root' })
export class ToastService {
  private _toasts = signal<Toast[]>([]);
  readonly toasts = this._toasts.asReadonly();

  addToast(message: string, variant: ToastVariant = 'info', duration = 5000): number {
    const id = ++toastIdGen;
    this._toasts.update(t => [...t, { id, message, variant }]);
    if (duration > 0) {
      setTimeout(() => this.removeToast(id), duration);
    }
    return id;
  }

  removeToast(id: number): void {
    this._toasts.update(t => t.filter(x => x.id !== id));
  }
}
