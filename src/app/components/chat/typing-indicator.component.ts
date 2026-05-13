import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-typing-indicator',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="typing-indicator">
      <span class="typing-dots"><span></span><span></span><span></span></span>
      <span class="typing-text">
        @if (users.length === 1) { {{ users[0] }} is typing... }
        @else if (users.length === 2) { {{ users[0] }} and {{ users[1] }} are typing... }
        @else { Several people are typing... }
      </span>
    </div>
  `,
  styleUrl: './typing-indicator.css',
})
export class TypingIndicatorComponent {
  @Input() users: string[] = [];
}
