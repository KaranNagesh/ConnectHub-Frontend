import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ToastService } from '../../services/toast.service';

@Component({
  selector: 'app-toast-container',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="toast-container">
      @for (toast of toastService.toasts(); track toast.id) {
        <div class="toast" [attr.data-variant]="toast.variant">
          <span class="toast-message">{{ toast.message }}</span>
          <button class="toast-close" (click)="toastService.removeToast(toast.id)">✕</button>
        </div>
      }
    </div>
  `,
  styles: [`
    .toast-container {
      position: fixed;
      bottom: 1rem;
      right: 1rem;
      z-index: 9999;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      max-width: 360px;
    }
    .toast {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.75rem 1rem;
      border-radius: var(--radius-lg, 12px);
      background: var(--surface, #fff);
      box-shadow: 0 4px 16px rgba(0,0,0,0.15);
      animation: slideIn 0.2s ease;
    }
    .toast[data-variant=danger] { background: #fee2e2; color: #991b1b; }
    .toast[data-variant=warning] { background: #fef3c7; color: #92400e; }
    .toast[data-variant=success] { background: #dcfce7; color: #166534; }
    .toast[data-variant=info] { background: var(--surface); }
    .toast-close { background: none; border: none; cursor: pointer; opacity: 0.6; font-size: 1rem; }
    .toast-close:hover { opacity: 1; }
    @keyframes slideIn { from { transform: translateX(100%); opacity: 0; } }
  `]
})
export class ToastContainerComponent {
  toastService = inject(ToastService);
}
