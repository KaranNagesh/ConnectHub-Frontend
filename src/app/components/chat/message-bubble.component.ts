import {
  Component, Input, Output, EventEmitter, signal,
  ChangeDetectionStrategy, OnDestroy, OnChanges, inject
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Message } from '../../services/chat.service';
import { ApiService } from '../../services/api.service';
import { format } from 'date-fns';

export function decodeHtml(text: string): string {
  if (!text) return '';
  const doc = new DOMParser().parseFromString(text, 'text/html');
  return doc.documentElement.textContent || '';
}

const PALETTE = ['#FF8E72','#7AC9A7','#B8A4F4','#FFB547','#F47174','#6BCEEA','#FF9F87','#9D8FF5'];
const COMMON_EMOJIS = ['👍','❤️','😂','😮','😢','😡','🎉','🙏'];

@Component({
  selector: 'app-message-bubble',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './message-bubble.component.html',
  styleUrl: './message-bubble.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MessageBubbleComponent implements OnChanges, OnDestroy {
  @Input() message!: Message & { showAvatar?: boolean };
  @Input() isOwn = false;
  @Input() showAvatar = true;
  @Input() currentUserId?: string;
  @Input() canModerate = false;
  @Input() reactions: { userId: string; emoji: string }[] = [];
  @Output() onReply = new EventEmitter<Message>();
  @Output() onEdit = new EventEmitter<string>();
  @Output() onDelete = new EventEmitter<void>();
  @Output() onReact = new EventEmitter<string>();

  hovered = signal(false);
  editing = signal(false);
  showMenu = signal(false);
  showEmojiPicker = signal(false);
  resolvedMediaUrl = signal('');
  resolvingMedia = signal(false);
  imageErrored = signal(false);
  editText = '';
  private leaveTimer: ReturnType<typeof setTimeout> | null = null;
  private api = inject(ApiService);
  private mediaRequestId = 0;
  private resolvedMediaId = '';

  readonly COMMON_EMOJIS = COMMON_EMOJIS;

  get decodedContent(): string {
    return decodeHtml(this.message.content || '');
  }

  get time(): string {
    const ts = (this.message as any).sentAt || this.message.timestamp;
    if (!ts) return '';
    try { return format(new Date(ts), 'h:mm a'); } catch { return ''; }
  }

  get senderInitial(): string {
    return Array.from(this.message.senderName || '?')[0]?.toUpperCase() || '?';
  }

  get messageStatus(): string {
    return (this.message.deliveryStatus || 'SENT').toUpperCase();
  }

  get statusClass(): string {
    return this.messageStatus.toLowerCase();
  }

  get avatarBg(): string {
    if (this.isOwn) return 'linear-gradient(135deg, var(--primary) 0%, var(--primary-hover) 100%)';
    const name = this.message.senderName || '?';
    return PALETTE[(name.codePointAt(0) || 0) % PALETTE.length];
  }

  get isImage(): boolean {
    const ft = (this.message as any).fileType || '';
    const url = this.message.fileUrl || this.message.thumbnailUrl || '';
    return ft.startsWith('image/') || (this.message.type || '').toUpperCase() === 'IMAGE' || url.match(/\.(jpg|jpeg|png|gif|webp)(\?|$)/i) !== null;
  }

  get isFile(): boolean {
    return !!(this.message.fileUrl && !this.isImage);
  }

  get mediaId(): string {
    return String((this.message as any).mediaId || '');
  }

  get mediaHref(): string {
    return this.resolvedMediaUrl() || this.message.fileUrl || this.message.thumbnailUrl || '#';
  }

  get imageSrc(): string {
    if (this.resolvedMediaUrl()) return this.resolvedMediaUrl();
    if (this.mediaId && this.resolvingMedia()) return '';
    return this.message.thumbnailUrl || this.message.fileUrl || '';
  }

  get isImagePending(): boolean {
    return this.isImage && !!this.mediaId && this.resolvingMedia() && !this.resolvedMediaUrl();
  }

  get shouldShowText(): boolean {
    const text = this.decodedContent.trim();
    if (!text || this.message.isDeleted) return false;
    if (this.isImage && (this.message.fileUrl || this.message.thumbnailUrl || this.mediaId)) {
      return false;
    }
    if (this.isFile && text === (this.message.fileName || '')) return false;
    return true;
  }

  get groupedReactions(): { emoji: string; count: number; mine: boolean }[] {
    const map = new Map<string, { count: number; mine: boolean }>();
    for (const r of (this.reactions || [])) {
      const ex = map.get(r.emoji);
      if (ex) {
        ex.count++;
        ex.mine = ex.mine || String(r.userId) === String(this.currentUserId);
      }
      else map.set(r.emoji, { count: 1, mine: String(r.userId) === String(this.currentUserId) });
    }
    return Array.from(map.entries()).map(([emoji, { count, mine }]) => ({ emoji, count, mine }));
  }

  startEdit() {
    this.editText = decodeHtml(this.message.content || '');
    this.editing.set(true);
    this.showMenu.set(false);
  }

  saveEdit() {
    const trimmed = this.editText.trim();
    if (trimmed && trimmed !== this.message.content) this.onEdit.emit(trimmed);
    this.editing.set(false);
  }

  cancelEdit() { this.editing.set(false); }

  onPointerEnter() {
    if (this.leaveTimer) {
      clearTimeout(this.leaveTimer);
      this.leaveTimer = null;
    }
    this.hovered.set(true);
  }

  ngOnChanges() {
    this.imageErrored.set(false);
    this.resolveMediaUrl();
  }

  handleImageError() {
    this.imageErrored.set(true);
  }

  onPointerLeave(event: MouseEvent) {
    const current = event.currentTarget as Node | null;
    const next = event.relatedTarget as Node | null;
    if (current && next && current.contains(next)) return;

    if (this.leaveTimer) clearTimeout(this.leaveTimer);
    this.leaveTimer = setTimeout(() => {
      this.hovered.set(false);
      this.showMenu.set(false);
      this.showEmojiPicker.set(false);
      this.leaveTimer = null;
    }, 180);
  }

  toggleEmojiPicker(event: MouseEvent) {
    event.stopPropagation();
    this.showMenu.set(false);
    this.hovered.set(true);
    this.showEmojiPicker.update(v => !v);
  }

  onEditKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.saveEdit(); }
    if (e.key === 'Escape') this.cancelEdit();
  }

  handleReact(emoji: string) {
    this.onReact.emit(emoji);
    this.showEmojiPicker.set(false);
  }

  ngOnDestroy() {
    if (this.leaveTimer) clearTimeout(this.leaveTimer);
  }

  private resolveMediaUrl() {
    const mediaId = this.mediaId;
    if (!mediaId) {
      this.resolvedMediaId = '';
      this.resolvedMediaUrl.set('');
      this.resolvingMedia.set(false);
      return;
    }
    if (mediaId === this.resolvedMediaId && (this.resolvedMediaUrl() || this.resolvingMedia())) return;

    this.resolvedMediaId = mediaId;
    this.resolvedMediaUrl.set('');
    this.resolvingMedia.set(true);
    const requestId = ++this.mediaRequestId;
    this.api.getMediaDownloadUrl(mediaId)
      .then(data => {
        if (requestId !== this.mediaRequestId) return;
        this.resolvedMediaUrl.set(data?.url || '');
      })
      .catch(() => {
        if (requestId === this.mediaRequestId) this.resolvedMediaUrl.set('');
      })
      .finally(() => {
        if (requestId === this.mediaRequestId) this.resolvingMedia.set(false);
      });
  }
}
