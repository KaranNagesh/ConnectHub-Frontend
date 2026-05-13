import { Component, signal, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-rate-limit-toast',
  standalone: true,
  imports: [CommonModule],
  template: `
    @if (visible()) {
      <div class="rate-limit-toast">
        <span>⚠️ Too many requests. Please slow down.</span>
        <button (click)="visible.set(false)" type="button">✕</button>
      </div>
    }
  `,
  styleUrl: './rate-limit-toast.css',
})
export class RateLimitToastComponent implements OnInit, OnDestroy {
  visible = signal(false);
  private dismissTimer: any;

  private handler = () => {
    this.visible.set(true);
    clearTimeout(this.dismissTimer);
    this.dismissTimer = setTimeout(() => this.visible.set(false), 8000);
  };

  ngOnInit() { window.addEventListener('rateLimitHit', this.handler); }
  ngOnDestroy() { window.removeEventListener('rateLimitHit', this.handler); }
}
