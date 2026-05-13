import { Component, Input, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ThemeService } from '../../services/theme.service';

@Component({
  selector: 'app-theme-toggle',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button class="theme-toggle" [class.compact]="compact"
      (click)="themeService.toggle()" type="button"
      [title]="themeService.theme() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'">
      @if (themeService.theme() === 'dark') { 🌙 } @else { ☀️ }
    </button>
  `,
  styleUrl: './../chat/theme-toggle.css',
})
export class ThemeToggleComponent {
  @Input() compact = false;
  themeService = inject(ThemeService);
}
