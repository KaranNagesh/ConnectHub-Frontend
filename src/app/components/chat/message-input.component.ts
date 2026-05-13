import {
  Component, Input, Output, EventEmitter, signal,
  ViewChild, ElementRef, OnChanges, SimpleChanges, inject, ChangeDetectionStrategy
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Room, Member, Message } from '../../services/chat.service';
import { ApiService } from '../../services/api.service';
import { ToastService } from '../../services/toast.service';

const COMMON_EMOJIS = [
  '😀','😂','😍','🤔','😢','😡','👍','👎','❤️','🎉','🔥','✅',
  '😊','🙏','💪','👏','😎','🤣','😭','🥰','😱','💯','🎊','🌟',
];

@Component({
  selector: 'app-message-input',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './message-input.component.html',
  styleUrl: './message-input.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MessageInputComponent implements OnChanges {
  @Input() room: Room | null = null;
  @Input() roomId = '';
  @Input() members: Member[] = [];
  @Input() replyTo: Message | null = null;
  @Output() onSend = new EventEmitter<{
    content: string; mediaId?: string; fileUrl?: string; thumbnailUrl?: string;
    fileName?: string; fileSize?: number; fileType?: string; type?: string; replyToId?: string;
  }>();
  @Output() onTyping = new EventEmitter<void>();
  @Output() onCancelReply = new EventEmitter<void>();

  @ViewChild('textarea') textareaRef?: ElementRef<HTMLTextAreaElement>;
  @ViewChild('fileInput') fileInputRef?: ElementRef<HTMLInputElement>;

  private api = inject(ApiService);
  private toast = inject(ToastService);

  text = signal('');
  uploading = signal(false);
  showEmoji = signal(false);
  private typingTimeout: any;
  private lastTypingAt = 0;

  readonly COMMON_EMOJIS = COMMON_EMOJIS;

  ngOnChanges(changes: SimpleChanges) {
    if (changes['room']) {
      this.text.set('');
      this.showEmoji.set(false);
      setTimeout(() => {
        if (this.textareaRef) this.textareaRef.nativeElement.style.height = 'auto';
      });
    }
  }

  handleChange(event: Event) {
    this.text.set((event.target as HTMLTextAreaElement).value);
    this.autoResize();
    this.emitTyping();
  }

  autoResize() {
    const el = this.textareaRef?.nativeElement;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 140) + 'px';
  }

  handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      this.submit();
    }
    if (e.key === 'Escape') {
      this.showEmoji.set(false);
      if (this.replyTo) this.onCancelReply.emit();
    }
  }

  submit() {
    const trimmed = this.text().trim();
    if (!trimmed) return;
    this.onSend.emit({
      content: trimmed,
      replyToId: this.replyTo?.messageId,
    });
    this.text.set('');
    this.showEmoji.set(false);
    setTimeout(() => {
      if (this.textareaRef) {
        this.textareaRef.nativeElement.style.height = 'auto';
        this.textareaRef.nativeElement.focus();
      }
    });
  }

  insertEmoji(emoji: string) {
    const ta = this.textareaRef?.nativeElement;
    const current = this.text();
    if (!ta) { this.text.set(current + emoji); return; }
    const start = ta.selectionStart ?? current.length;
    const end = ta.selectionEnd ?? current.length;
    this.text.set(current.slice(0, start) + emoji + current.slice(end));
    requestAnimationFrame(() => {
      ta.focus();
      const caret = start + emoji.length;
      ta.setSelectionRange(caret, caret);
      this.autoResize();
    });
    this.showEmoji.set(false);
  }

  triggerFileUpload() {
    this.fileInputRef?.nativeElement.click();
  }

  async handleFileUpload(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const rid = this.room?.roomId || this.roomId;
    if (!rid) return;
    if (!this.isAllowedFile(file)) {
      this.toast.addToast('This file type is not supported for sharing.', 'warning');
      if (this.fileInputRef) this.fileInputRef.nativeElement.value = '';
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      this.toast.addToast('File is larger than the 25MB upload limit.', 'warning');
      if (this.fileInputRef) this.fileInputRef.nativeElement.value = '';
      return;
    }
    this.uploading.set(true);
    try {
      const media = await this.api.uploadFile(file, rid);
      const url = media.url || media.fileUrl || media.mediaUrl;
      if (!url) throw new Error('Upload completed but no media URL was returned.');
      const originalName = media.originalName || media.fileName || file.name;
      const mimeType = media.mimeType || media.fileType || file.type;
      this.onSend.emit({
        content: originalName,
        mediaId: media.mediaId || media.id,
        fileUrl: url,
        thumbnailUrl: media.thumbnailUrl,
        fileName: originalName,
        fileSize: media.sizeKb != null ? Number(media.sizeKb) * 1024 : file.size,
        fileType: mimeType,
        type: mimeType.startsWith('image/') ? 'IMAGE' : 'FILE',
      });
    } catch (err: any) {
      if (!err?.message?.includes('429')) {
        if (err?.message?.includes('no media URL')) {
          this.toast.addToast('Upload finished, but the media link was missing.', 'danger');
        }
      }
    } finally {
      this.uploading.set(false);
      if (this.fileInputRef) this.fileInputRef.nativeElement.value = '';
    }
  }

  private emitTyping() {
    const now = Date.now();
    if (now - this.lastTypingAt > 1200) {
      this.onTyping.emit();
      this.lastTypingAt = now;
    }
    clearTimeout(this.typingTimeout);
    this.typingTimeout = setTimeout(() => {
      this.lastTypingAt = 0;
    }, 3000);
  }

  private isAllowedFile(file: File): boolean {
    const allowedTypes = [
      'image/jpeg', 'image/png', 'image/gif', 'image/webp',
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/zip',
      'text/plain',
    ];
    const allowedExt = /\.(jpe?g|png|gif|webp|pdf|docx?|zip|txt)$/i;
    return allowedTypes.includes(file.type) || allowedExt.test(file.name);
  }
}
