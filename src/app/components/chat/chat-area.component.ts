import {
  Component, Input, OnInit, OnDestroy, OnChanges, AfterViewChecked,
  signal, inject, ViewChild, ElementRef, effect,
  ChangeDetectorRef, ChangeDetectionStrategy, computed
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../services/auth.service';
import { ChatService, Message, Member } from '../../services/chat.service';
import { ApiService } from '../../services/api.service';
import { WebSocketService } from '../../services/websocket.service';
import { MessageBubbleComponent } from './message-bubble.component';
import { MessageInputComponent } from './message-input.component';
import { TypingIndicatorComponent } from './typing-indicator.component';
import { format, isToday, isYesterday } from 'date-fns';
import { cleanAvatarUrl } from '../../core/avatar-url';

type MediaItem = {
  mediaId?: string;
  url: string;
  previewUrl?: string;
  thumbnailUrl?: string;
  originalName?: string;
  filename?: string;
  mimeType?: string;
  sizeKb?: number;
  uploadedAt?: string;
};

type SendPayload = {
  content: string;
  mediaId?: string;
  fileUrl?: string;
  thumbnailUrl?: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  type?: string;
  replyToId?: string;
};

@Component({
  selector: 'app-chat-area',
  standalone: true,
  imports: [CommonModule, FormsModule, MessageBubbleComponent, MessageInputComponent, TypingIndicatorComponent],
  templateUrl: './chat-area.component.html',
  styleUrl: './chat-area.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: flex; flex: 1; min-height: 0; min-width: 0;' }
})
export class ChatAreaComponent implements OnInit, OnDestroy, OnChanges, AfterViewChecked {
  @Input() wsConnected = false;
  @ViewChild('messagesEnd') messagesEnd?: ElementRef;
  @ViewChild('messagesContainer') messagesContainer?: ElementRef<HTMLElement>;

  private auth = inject(AuthService);
  chatService = inject(ChatService);
  private api = inject(ApiService);
  private ws = inject(WebSocketService);
  private cdr = inject(ChangeDetectorRef);

  loading = signal(true);
  loadingMore = signal(false);
  hasMore = signal(true);
  showScrollBtn = signal(false);
  replyTo = signal<Message | null>(null);
  showSearch = signal(false);
  showInfoPanel = signal(false);
  pinnedMsg = signal<Message | null>(null);
  toast = signal<{ msg: string; kind: string } | null>(null);
  searchResults = signal<Message[]>([]);
  searchLoading = signal(false);
  mediaItems = signal<MediaItem[]>([]);
  mediaLoading = signal(false);
  roomAvatarUploading = signal(false);
  failedMediaPreviews = signal<Set<string>>(new Set());
  memberResults = signal<any[]>([]);
  memberSearching = signal(false);

  searchQuery = '';
  addMemberQuery = '';
  roomDraft = { name: '', description: '', avatarUrl: '', maxMembers: 500 };

  private typingTimers = new Map<string, any>();
  private shouldScrollBottom = false;
  private loadedRoomId: string | null = null;
  private keyHandler?: (e: KeyboardEvent) => void;
  private mediaSyncTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {
    effect(() => {
      const roomId = this.chatService.activeRoomId();
      if (roomId && roomId !== this.loadedRoomId) {
        if (this.loadedRoomId) this.ws.unsubscribeFromRoom(this.loadedRoomId);
        this.loadedRoomId = roomId;
        this.loadRoom(roomId);
      }
    });
  }

  ngOnInit() {
    this.keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        this.replyTo.set(null);
        this.showSearch.set(false);
        this.showInfoPanel.set(false);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        this.showSearch.update(v => !v);
      }
    };
    window.addEventListener('keydown', this.keyHandler);
  }

  ngOnChanges() {
    const roomId = this.chatService.activeRoomId();
    if (this.wsConnected && roomId) this.subscribeToRoom(roomId);
  }

  ngOnDestroy() {
    if (this.keyHandler) window.removeEventListener('keydown', this.keyHandler);
    if (this.loadedRoomId) this.ws.unsubscribeFromRoom(this.loadedRoomId);
    this.typingTimers.forEach(t => clearTimeout(t));
    this.typingTimers.clear();
    this.mediaSyncTimers.forEach(t => clearTimeout(t));
    this.mediaSyncTimers.clear();
  }

  ngAfterViewChecked() {
    if (this.shouldScrollBottom) {
      this.scrollToBottom('auto');
      this.shouldScrollBottom = false;
    }
  }

  get user() { return this.auth.user(); }
  get activeRoomId() { return this.chatService.activeRoomId(); }
  get room() { return this.chatService.activeRoom(); }

  otherMember = computed(() => {
    const uid = this.user?.userId;
    return this.roomMembers().find(m => String(m.userId) !== String(uid)) || null;
  });

  headerName = computed(() => {
    const room = this.chatService.activeRoom();
    if (!room) return 'Chat';
    if (room.type === 'DM') {
      const other = this.otherMember();
      if (other) return this.memberDisplayName(other);
      if (room.name?.startsWith('DM with ')) return room.name.substring(8);
      if (this.isCurrentUserLabel(room.name)) return 'Direct Message';
    }
    return room.name || 'Chat';
  });

  headerInitial = computed(() => (this.headerName() || '?').charAt(0).toUpperCase());

  headerAvatarUrl = computed(() => {
    const room = this.chatService.activeRoom();
    if (room?.type === 'DM') return cleanAvatarUrl(this.otherMember()?.avatarUrl || room.avatarUrl);
    return cleanAvatarUrl(room?.avatarUrl);
  });

  headerAvatarColor = computed(() => {
    const palette = ['#2563eb', '#059669', '#dc2626', '#7c3aed', '#0f766e', '#b45309'];
    return palette[(this.headerName().codePointAt(0) || 0) % palette.length];
  });

  isOtherOnline = computed(() => {
    const other = this.otherMember();
    if (!other || other.status === 'INVISIBLE') return false;
    return other.online || other.status === 'ONLINE' || this.chatService.onlineUsers().has(String(other.userId));
  });

  typingEntries = computed(() => {
    const typing = this.chatService.typingUsers()[this.activeRoomId ?? ''] || {};
    const uid = this.user?.userId;
    return Object.entries(typing).filter(([id]) => String(id) !== String(uid));
  });

  typingNames = computed(() =>
    this.typingEntries()
      .map(([id, entry]) => this.displayNameForUser(id, entry.username))
      .filter(Boolean)
  );

  roomMembers = computed(() => {
    const id = this.activeRoomId;
    return id ? (this.chatService.members()[id] || []) : [];
  });

  currentMember = computed(() => {
    const uid = this.user?.userId;
    return this.roomMembers().find(m => String(m.userId) === String(uid)) || null;
  });

  isRoomAdmin = computed(() => {
    const room = this.room;
    const user = this.user;
    if (!room || !user) return false;
    if (user.role === 'ADMIN' || user.role === 'PLATFORM_ADMIN') return true;
    if (String(room.ownerId || room.createdById) === String(user.userId)) return true;
    return (this.currentMember()?.role || '').toUpperCase() === 'ADMIN';
  });

  imageMedia = computed(() => this.mediaItems().filter(item => this.isImageMedia(item)));
  fileMedia = computed(() => this.mediaItems().filter(item => !this.isImageMedia(item)));

  groupedMessages = computed(() => {
    const roomId = this.activeRoomId;
    const msgs = this.chatService.messages()[roomId ?? ''] || [];
    const members = this.chatService.members()[roomId ?? ''] || [];
    const groups: Array<{ date: Date; dateLabel: string; messages: Array<Message & { showAvatar: boolean }> }> = [];
    let currentGroup: (typeof groups)[0] | null = null;
    const displayMsgs = this.withReplyContexts(msgs.map(msg => this.withDisplaySender(msg, members)));

    for (let i = 0; i < displayMsgs.length; i++) {
      const msg = displayMsgs[i];
      const date = new Date(msg.timestamp);
      const dateKey = format(date, 'yyyy-MM-dd');
      if (!currentGroup || format(new Date(currentGroup.date), 'yyyy-MM-dd') !== dateKey) {
        const label = isToday(date) ? 'Today' : isYesterday(date) ? 'Yesterday' : format(date, 'EEE, MMM d');
        currentGroup = { date, dateLabel: label, messages: [] };
        groups.push(currentGroup);
      }

      const prev = i > 0 ? displayMsgs[i - 1] : null;
      const timeDiff = prev ? (date.getTime() - new Date(prev.timestamp).getTime()) / 60000 : Infinity;
      const showAvatar = !prev || String(prev.senderId) !== String(msg.senderId) || timeDiff > 5;
      currentGroup.messages.push({ ...msg, showAvatar });
    }
    return groups;
  });

  private async loadRoom(roomId: string) {
    this.loading.set(true);
    this.pinnedMsg.set(null);
    this.replyTo.set(null);
    this.showSearch.set(false);
    this.searchQuery = '';
    this.searchResults.set([]);

    try {
      const [msgs, members] = await Promise.all([
        this.api.getMessages(roomId),
        this.api.getRoomMembers(roomId).then(m => this.enrichRoomMembers(m)),
      ]);
      const list = msgs?.content || msgs;
      const arr: Message[] = Array.isArray(list) ? [...list].reverse() : [];
      this.chatService.setMessages(roomId, arr);
      this.scheduleMediaMetadataSync(roomId, 0);
      this.loadReactions(arr);
      this.chatService.setMembers(roomId, members);
      this.hasMore.set(arr.length >= 50);
      const pinned = arr.find(m => (m as any).isPinned || m.messageId === this.room?.pinnedMessageId);
      if (pinned) this.pinnedMsg.set(pinned);
      this.syncRoomDraft();
      this.shouldScrollBottom = true;
      await this.markRead(roomId);
    } catch (e) {
      this.showToast('Could not load this room', 'danger');
    } finally {
      this.loading.set(false);
      this.chatService.clearUnread(roomId);
      this.subscribeToRoom(roomId);
      this.cdr.markForCheck();
    }
  }

  private async enrichRoomMembers(members: any[]): Promise<Member[]> {
    if (!members?.length) return [];
    const ids = members.map(m => String(m.userId));
    try {
      const [users, presences] = await Promise.all([
        this.api.getUsersByIds(ids).catch(() => []),
        this.api.getBulkPresence(ids).catch(() => []),
      ]);
      return members.map(m => {
        const uid = String(m.userId);
        const profile = users.find((x: any) => String(x.userId) === uid) || {};
        const presence = presences.find((x: any) => String(x.userId) === uid) || {};
        const status = presence.status || profile.status;
        const avatarUrl = cleanAvatarUrl(profile.avatarUrl || m.avatarUrl);
        return {
          ...m,
          ...profile,
          avatarUrl,
          userId: uid,
          role: m.role || 'MEMBER',
          muted: m.muted ?? m.isMuted ?? false,
          status,
          online: status === 'ONLINE',
          lastSeenAt: presence.lastSeenAt || profile.lastSeenAt,
        };
      });
    } catch {
      return members.map(m => ({ ...m, userId: String(m.userId), muted: m.muted ?? m.isMuted ?? false }));
    }
  }

  private subscribeToRoom(roomId: string) {
    this.ws.subscribeToRoom(roomId, {
      onMessage: (msg: Message) => {
        const msgs = this.chatService.messages()[roomId] || [];
        const optimistic = msgs.find(m =>
          m.messageId?.startsWith('opt-') &&
          String(m.senderId) === String(msg.senderId) &&
          m.content === msg.content
        );
        const incoming: Message = optimistic ? {
          ...msg,
          mediaId: msg.mediaId || optimistic.mediaId,
          fileName: msg.fileName || optimistic.fileName,
          fileType: msg.fileType || optimistic.fileType,
          fileSize: msg.fileSize || optimistic.fileSize,
          thumbnailUrl: msg.thumbnailUrl || optimistic.thumbnailUrl,
          fileUrl: msg.fileUrl || optimistic.fileUrl,
        } : msg;
        if (optimistic) this.chatService.removeOptimisticMessage(roomId, String(msg.senderId), optimistic.content);
        this.chatService.addMessage(roomId, incoming);
        if (this.isMediaMessage(incoming) && !incoming.mediaId) {
          this.scheduleMediaMetadataSync(roomId);
        }

        const isMine = String(incoming.senderId) === String(this.user?.userId);
        const nearBottom = this.isNearBottom();
        if (nearBottom || isMine) {
          this.shouldScrollBottom = true;
          this.markRead(roomId);
        } else {
          this.chatService.incrementUnread(roomId);
        }
        this.cdr.markForCheck();
      },
      onTyping: (data: any) => {
        const senderId = data.senderId ?? data.userId;
        if (!senderId || String(senderId) === String(this.user?.userId)) return;
        if (data.isTyping === false || data.typing === false) {
          this.chatService.removeTypingUser(roomId, String(senderId));
          return;
        }
        const username = this.displayNameForUser(senderId, data.senderUsername ?? data.username);
        this.chatService.setTypingUser(roomId, String(senderId), username);
        clearTimeout(this.typingTimers.get(String(senderId)));
        const timer = setTimeout(() => this.chatService.removeTypingUser(roomId, String(senderId)), 3500);
        this.typingTimers.set(String(senderId), timer);
        this.cdr.markForCheck();
      },
      onRead: (data: any) => {
        if (String(data.readerId) !== String(this.user?.userId)) {
          this.chatService.updateMessageStatus(roomId, data.upToMessageId, 'READ');
          this.cdr.markForCheck();
        }
      },
      onEdit: (data: any) => {
        this.chatService.editMessage(roomId, data.messageId, data.newContent ?? data.content);
        this.cdr.markForCheck();
      },
      onDelete: (data: any) => {
        this.chatService.deleteMessage(roomId, data.messageId);
        this.cdr.markForCheck();
      },
      onReaction: (data: any) => {
        const senderId = data.senderId ?? data.userId;
        const action = data.action ?? data.type;
        if (action === 'ADD') this.chatService.addReaction(data.messageId, { userId: String(senderId), emoji: data.emoji });
        else this.chatService.removeReaction(data.messageId, String(senderId), data.emoji);
        this.cdr.markForCheck();
      },
    });
  }

  async loadMore() {
    const roomId = this.activeRoomId;
    if (!roomId || this.loadingMore() || !this.hasMore()) return;
    const msgs = this.chatService.messages()[roomId] || [];
    if (!msgs.length) return;
    const before = msgs[0].timestamp;
    this.loadingMore.set(true);
    try {
      const data = await this.api.getMessages(roomId, before);
      const list = data?.content || data;
      const older: Message[] = Array.isArray(list) ? [...list].reverse() : [];
      if (older.length < 50) this.hasMore.set(false);
      if (older.length) {
        const container = this.messagesContainer?.nativeElement;
        const prevHeight = container?.scrollHeight || 0;
        this.chatService.prependMessages(roomId, older);
        this.loadReactions(older);
        setTimeout(() => {
          if (container) container.scrollTop = container.scrollHeight - prevHeight;
        }, 0);
      }
    } catch {
      this.showToast('Could not load older messages', 'danger');
    } finally {
      this.loadingMore.set(false);
      this.cdr.markForCheck();
    }
  }

  onScroll(event: Event) {
    const el = event.target as HTMLElement;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    this.showScrollBtn.set(distance > 280);
    if (el.scrollTop < 80) this.loadMore();
    if (distance < 120 && this.activeRoomId) this.markRead(this.activeRoomId);
  }

  scrollToBottom(behavior: ScrollBehavior = 'smooth') {
    setTimeout(() => this.messagesEnd?.nativeElement?.scrollIntoView({ behavior, block: 'end' }), 0);
  }

  sendMessage(payload: SendPayload) {
    const roomId = this.activeRoomId;
    const user = this.user;
    if (!roomId || !user) return;

    const optimisticId = this.createLocalId('opt');
    const optimisticMsg: Message = {
      messageId: optimisticId,
      roomId,
      senderId: user.userId,
      senderName: user.fullName || user.username,
      senderAvatarUrl: user.avatarUrl,
      content: payload.content,
      mediaId: payload.mediaId,
      fileUrl: payload.fileUrl,
      thumbnailUrl: payload.thumbnailUrl,
      fileName: payload.fileName,
      fileSize: payload.fileSize,
      fileType: payload.fileType,
      replyToId: payload.replyToId,
      timestamp: new Date().toISOString(),
      type: payload.type || (payload.fileUrl ? 'FILE' : 'TEXT'),
      deliveryStatus: 'SENT',
    };
    this.chatService.addMessage(roomId, optimisticMsg);
    this.ws.sendMessage(roomId, {
      senderId: user.userId,
      senderUsername: user.fullName || user.username,
      content: payload.content,
      fileUrl: payload.fileUrl,
      thumbnailUrl: payload.thumbnailUrl,
      replyToId: payload.replyToId,
      type: optimisticMsg.type,
    });
    this.replyTo.set(null);
    this.shouldScrollBottom = true;
    this.cdr.markForCheck();
  }

  sendTyping() {
    const roomId = this.activeRoomId;
    const user = this.user;
    if (!roomId || !user || !this.wsConnected) return;
    this.ws.sendTyping(roomId, user.userId, user.username || '');
  }

  async editMessage(messageId: string, content: string) {
    const roomId = this.activeRoomId;
    if (!roomId) return;
    try {
      await this.api.editMessage(messageId, content);
      this.ws.sendEditMessage(roomId, messageId, content);
    } catch {}
  }

  async deleteMessage(messageId: string) {
    const roomId = this.activeRoomId;
    if (!roomId) return;
    try {
      await this.api.deleteMessage(messageId);
      this.ws.sendDeleteMessage(roomId, messageId);
      this.chatService.deleteMessage(roomId, messageId);
    } catch {}
  }

  async toggleReaction(messageId: string, emoji: string) {
    const roomId = this.activeRoomId;
    const user = this.user;
    if (!roomId || !user) return;
    const reactions = this.chatService.messageReactions()[messageId] || [];
    const mine = reactions.find(r => String(r.userId) === String(user.userId) && r.emoji === emoji);
    try {
      if (mine) {
        await this.api.removeReaction(messageId, emoji);
        this.ws.sendReaction(roomId, messageId, emoji, 'REMOVE');
        this.chatService.removeReaction(messageId, String(user.userId), emoji);
      } else {
        await this.api.addReaction(messageId, emoji);
        this.ws.sendReaction(roomId, messageId, emoji, 'ADD');
        this.chatService.addReaction(messageId, { userId: String(user.userId), emoji });
      }
    } catch {}
  }

  async runSearch() {
    const roomId = this.activeRoomId;
    const q = this.searchQuery.trim();
    if (!roomId || q.length < 2) {
      this.searchResults.set([]);
      return;
    }
    this.searchLoading.set(true);
    try {
      const results = await this.api.searchMessages(roomId, q);
      this.searchResults.set(Array.isArray(results) ? results : []);
    } catch {
      this.searchResults.set([]);
    } finally {
      this.searchLoading.set(false);
      this.cdr.markForCheck();
    }
  }

  clearSearch() {
    this.searchQuery = '';
    this.searchResults.set([]);
    this.showSearch.set(false);
  }

  async toggleInfoPanel() {
    this.showInfoPanel.update(v => !v);
    if (this.showInfoPanel()) {
      this.syncRoomDraft();
      await this.loadMedia();
    }
  }

  async loadMedia() {
    const roomId = this.activeRoomId;
    if (!roomId) return;
    this.mediaLoading.set(true);
    try {
      const data = await this.api.getRoomMedia(roomId);
      const items = await this.hydrateImageMediaPreviews(this.normalizeMediaItems(data));
      this.failedMediaPreviews.set(new Set());
      this.mediaItems.set(items);
      this.applyMediaMetadata(roomId, items);
    } catch {
      this.mediaItems.set([]);
    } finally {
      this.mediaLoading.set(false);
      this.cdr.markForCheck();
    }
  }

  async openMedia(item: MediaItem, event: Event) {
    if (!item.mediaId) return;
    event.preventDefault();
    try {
      const data = await this.api.getMediaDownloadUrl(item.mediaId);
      const url = data?.url || item.url;
      window.open(url, '_blank', 'noopener');
    } catch {
      window.open(item.url, '_blank', 'noopener');
    }
  }

  mediaPreviewSrc(item: MediaItem): string {
    return item.previewUrl || item.thumbnailUrl || item.url;
  }

  mediaPreviewKey(item: MediaItem): string {
    return String(item.mediaId || item.url || item.filename || item.originalName || '');
  }

  mediaPreviewFailed(item: MediaItem): boolean {
    return this.failedMediaPreviews().has(this.mediaPreviewKey(item));
  }

  markMediaPreviewFailed(item: MediaItem) {
    const key = this.mediaPreviewKey(item);
    if (!key) return;
    this.failedMediaPreviews.update(keys => new Set([...keys, key]));
    this.cdr.markForCheck();
  }

  async handleRoomAvatarUpload(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    try {
      if (!this.validateRoomAvatarFile(file)) return;
      const roomId = this.activeRoomId;
      if (!roomId || !this.isRoomAdmin()) return;

      this.roomAvatarUploading.set(true);
      const updated = await this.api.uploadRoomAvatar(roomId, file);
      const avatarUrl = cleanAvatarUrl(updated.avatarUrl);
      this.roomDraft.avatarUrl = avatarUrl || '';
      this.chatService.updateRoom(roomId, { ...updated, avatarUrl });
      this.showToast('Group photo updated');
    } catch {
      this.showToast('Could not upload group photo', 'err');
    } finally {
      this.roomAvatarUploading.set(false);
      input.value = '';
      this.cdr.markForCheck();
    }
  }

  async saveRoomSettings() {
    const roomId = this.activeRoomId;
    if (!roomId || !this.room || !this.isRoomAdmin()) return;
    try {
      const updated = await this.api.updateRoom(roomId, {
        ...this.room,
        name: this.roomDraft.name,
        description: this.roomDraft.description,
        avatarUrl: cleanAvatarUrl(this.roomDraft.avatarUrl) || '',
        maxMembers: Number(this.roomDraft.maxMembers) || 500,
      });
      this.chatService.updateRoom(roomId, updated);
      this.showToast('Room settings saved');
    } catch {}
  }

  async searchMembers() {
    const q = this.addMemberQuery.trim();
    if (q.length < 2) {
      this.memberResults.set([]);
      return;
    }
    this.memberSearching.set(true);
    try {
      const existing = new Set(this.roomMembers().map(m => String(m.userId)));
      const users = await this.api.searchUsers(q);
      this.memberResults.set((users || []).filter((u: any) => !existing.has(String(u.userId))));
    } catch {
      this.memberResults.set([]);
    } finally {
      this.memberSearching.set(false);
      this.cdr.markForCheck();
    }
  }

  async addMember(userId: string) {
    const roomId = this.activeRoomId;
    if (!roomId || !this.isRoomAdmin()) return;
    try {
      await this.api.addMember(roomId, userId);
      const members = await this.api.getRoomMembers(roomId).then(m => this.enrichRoomMembers(m));
      this.chatService.setMembers(roomId, members);
      this.addMemberQuery = '';
      this.memberResults.set([]);
    } catch {}
  }

  async removeMember(userId: string) {
    const roomId = this.activeRoomId;
    if (!roomId || !this.isRoomAdmin()) return;
    try {
      await this.api.removeMember(roomId, userId);
      this.chatService.setMembers(roomId, this.roomMembers().filter(m => String(m.userId) !== String(userId)));
    } catch {}
  }

  async toggleMemberRole(member: Member) {
    const roomId = this.activeRoomId;
    if (!roomId || !this.isRoomAdmin()) return;
    const next = (member.role || '').toUpperCase() === 'ADMIN' ? 'MEMBER' : 'ADMIN';
    try {
      await this.api.updateMemberRole(roomId, member.userId, next);
      this.chatService.setMembers(roomId, this.roomMembers().map(m => m.userId === member.userId ? { ...m, role: next } : m));
    } catch {}
  }

  async toggleMute(member: Member) {
    const roomId = this.activeRoomId;
    if (!roomId || !this.isRoomAdmin()) return;
    const muted = !member.muted;
    try {
      await this.api.muteMember(roomId, member.userId, muted);
      this.chatService.setMembers(roomId, this.roomMembers().map(m => m.userId === member.userId ? { ...m, muted } : m));
    } catch {}
  }

  async clearHistory() {
    const roomId = this.activeRoomId;
    if (!roomId || !this.isRoomAdmin()) return;
    if (!confirm('Clear all message history in this room?')) return;
    try {
      await this.api.clearHistory(roomId);
      this.chatService.setMessages(roomId, []);
      this.showToast('Room history cleared');
    } catch {}
  }

  showToast(msg: string, kind = 'ok') {
    this.toast.set({ msg, kind });
    setTimeout(() => this.toast.set(null), 2500);
  }

  trackMessage(_index: number, msg: Message) {
    return msg.messageId || msg.timestamp;
  }

  private async markRead(roomId: string) {
    const user = this.user;
    if (!user) return;
    const msgs = this.chatService.messages()[roomId] || [];
    const upTo = [...msgs].reverse().find(m => String(m.senderId) !== String(user.userId))?.messageId || msgs[msgs.length - 1]?.messageId;
    this.chatService.clearUnread(roomId);
    this.ws.sendRead(roomId, user.userId, upTo);
    this.api.markRoomRead(roomId, user.userId).catch(() => {});
  }

  private isNearBottom(): boolean {
    const el = this.messagesContainer?.nativeElement;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 180;
  }

  private syncRoomDraft() {
    const room = this.room;
    if (!room) return;
    this.roomDraft = {
      name: room.name || '',
      description: room.description || '',
      avatarUrl: room.avatarUrl || '',
      maxMembers: room.maxMembers || 500,
    };
  }

  private loadReactions(messages: Message[]) {
    const ids = messages.map(m => m.messageId).filter(Boolean).slice(0, 50) as string[];
    for (const id of ids) {
      this.api.getReactions(id)
        .then(reactions => {
          const normalized = (reactions || []).map((r: any) => ({
            userId: String(r.userId),
            emoji: r.emoji,
          }));
          this.chatService.setReactions(id, normalized);
          this.cdr.markForCheck();
        })
        .catch(() => {});
    }
  }

  private scheduleMediaMetadataSync(roomId: string, delay = 350) {
    const existing = this.mediaSyncTimers.get(roomId);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.mediaSyncTimers.delete(roomId);
      this.syncRoomMediaMetadata(roomId);
    }, delay);
    this.mediaSyncTimers.set(roomId, timer);
  }

  private async syncRoomMediaMetadata(roomId: string) {
    try {
      const data = await this.api.getRoomMedia(roomId);
      const items = await this.hydrateImageMediaPreviews(this.normalizeMediaItems(data));
      this.mediaItems.set(items);
      this.applyMediaMetadata(roomId, items);
    } catch {}
  }

  private normalizeMediaItems(data: any): MediaItem[] {
    const list = Array.isArray(data) ? data : data?.content || [];
    return (list || []).map((item: any) => ({
      ...item,
      mediaId: item.mediaId || item.id,
      url: item.url || item.fileUrl || item.mediaUrl,
      previewUrl: item.previewUrl,
      thumbnailUrl: item.thumbnailUrl,
      originalName: item.originalName || item.fileName,
      filename: item.filename,
      mimeType: item.mimeType || item.fileType,
      sizeKb: item.sizeKb,
      uploadedAt: item.uploadedAt,
    })).filter((item: MediaItem) => !!item.url);
  }

  private async hydrateImageMediaPreviews(items: MediaItem[]): Promise<MediaItem[]> {
    const imageItems = items.filter(item => this.isImageMedia(item) && item.mediaId);
    if (!imageItems.length) {
      return items.map(item => this.isImageMedia(item) ? { ...item, previewUrl: item.previewUrl || item.thumbnailUrl || item.url } : item);
    }

    const resolved = new Map<string, string>();
    await Promise.all(imageItems.map(async item => {
      try {
        const data = await this.api.getMediaDownloadUrl(String(item.mediaId));
        if (data?.url) resolved.set(String(item.mediaId), data.url);
      } catch {}
    }));

    return items.map(item => {
      if (!this.isImageMedia(item)) return item;
      const mediaId = item.mediaId ? String(item.mediaId) : '';
      return {
        ...item,
        previewUrl: (mediaId && resolved.get(mediaId)) || item.previewUrl || item.thumbnailUrl || item.url,
      };
    });
  }

  private isImageMedia(item: MediaItem): boolean {
    if ((item.mimeType || '').startsWith('image/')) return true;
    const name = (item.originalName || item.filename || item.url || '').toLowerCase();
    return /\.(jpe?g|png|gif|webp)(\?|$)/.test(name);
  }

  private validateRoomAvatarFile(file: File): boolean {
    const allowed = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
    if (!allowed.has(file.type)) {
      this.showToast('Choose a JPG, PNG, GIF, or WebP image', 'err');
      return false;
    }
    if (file.size > 5 * 1024 * 1024) {
      this.showToast('Group photo must be 5MB or smaller', 'err');
      return false;
    }
    return true;
  }

  private applyMediaMetadata(roomId: string, items: MediaItem[]) {
    if (!items.length) return;
    const byUrl = new Map<string, MediaItem>();
    for (const item of items) {
      if (item.url) byUrl.set(item.url, item);
      if (item.thumbnailUrl) byUrl.set(item.thumbnailUrl, item);
    }

    const current = this.chatService.messages()[roomId] || [];
    let changed = false;
    const enriched = current.map(msg => {
      const mediaKey = msg.fileUrl || (msg as any).mediaUrl || msg.thumbnailUrl || '';
      const item = mediaKey ? byUrl.get(mediaKey) : undefined;
      if (!item) return msg;

      const fileName = item.originalName || msg.fileName || item.filename;
      const fileType = item.mimeType || msg.fileType;
      const fileSize = item.sizeKb != null ? Number(item.sizeKb) * 1024 : msg.fileSize;
      const type = fileType?.startsWith('image/') ? 'IMAGE' : (msg.type || (item.url ? 'FILE' : undefined));
      const next: Message = {
        ...msg,
        mediaId: msg.mediaId || item.mediaId,
        fileUrl: msg.fileUrl || item.url,
        thumbnailUrl: msg.thumbnailUrl || item.thumbnailUrl,
        fileName,
        fileType,
        fileSize,
        type,
      };

      changed = changed
        || next.mediaId !== msg.mediaId
        || next.thumbnailUrl !== msg.thumbnailUrl
        || next.fileName !== msg.fileName
        || next.fileType !== msg.fileType
        || next.fileSize !== msg.fileSize
        || next.type !== msg.type;

      return next;
    });

    if (changed) {
      this.chatService.setMessages(roomId, enriched);
      this.cdr.markForCheck();
    }
  }

  private isMediaMessage(msg: Message): boolean {
    const type = (msg.type || '').toUpperCase();
    return !!(msg.fileUrl || (msg as any).mediaUrl || msg.thumbnailUrl || type === 'IMAGE' || type === 'FILE');
  }

  memberDisplayName(member: Member | null | undefined): string {
    if (!member) return 'User';
    return member.fullName || member.username || `User ${member.userId}`;
  }

  private displayNameForUser(userId: string | number | undefined, fallback?: string): string {
    const uid = userId != null ? String(userId) : '';
    const current = this.user;
    if (uid && current && String(current.userId) === uid) {
      return current.fullName || current.username || fallback || `User ${uid}`;
    }

    const member = this.roomMembers().find(m => String(m.userId) === uid);
    if (member) return this.memberDisplayName(member);

    const cleanFallback = (fallback || '').trim();
    if (cleanFallback && !this.isGenericUserLabel(cleanFallback, uid)) return cleanFallback;
    return uid ? `User ${uid}` : 'User';
  }

  private withDisplaySender(msg: Message, members: Member[]): Message {
    const uid = msg.senderId != null ? String(msg.senderId) : '';
    const member = members.find(m => String(m.userId) === uid);
    const current = this.user;
    const isCurrentUser = current && String(current.userId) === uid;
    const senderName = isCurrentUser
      ? (current.fullName || current.username || msg.senderName || `User ${uid}`)
      : (member ? this.memberDisplayName(member) : this.displayNameForUser(uid, msg.senderName));
    const senderAvatarUrl = isCurrentUser
      ? cleanAvatarUrl(current.avatarUrl || msg.senderAvatarUrl)
      : cleanAvatarUrl(member?.avatarUrl || msg.senderAvatarUrl);

    if (senderName === msg.senderName && senderAvatarUrl === msg.senderAvatarUrl) return msg;
    return { ...msg, senderName, senderAvatarUrl };
  }

  private withReplyContexts(messages: Message[]): Message[] {
    const byId = new Map<string, Message>();
    for (const msg of messages) {
      if (msg.messageId) byId.set(String(msg.messageId), msg);
    }

    return messages.map(msg => {
      const replyId = msg.replyToId ? String(msg.replyToId) : '';
      if (!replyId) return msg;
      const original = byId.get(replyId);
      if (!original) return msg;
      const hasUsefulSender = !!msg.replyToSenderName
        && !this.isGenericUserLabel(msg.replyToSenderName, String(original.senderId || ''));
      if (msg.replyToContent && hasUsefulSender) return msg;

      return {
        ...msg,
        replyToContent: msg.replyToContent || this.replyPreviewForMessage(original),
        replyToSenderName: hasUsefulSender
          ? msg.replyToSenderName
          : (original.senderName || this.displayNameForUser(original.senderId)),
      };
    });
  }

  private replyPreviewForMessage(msg: Message): string {
    const content = this.decodeHtml(msg.content || '').trim();
    if (content) return content;
    const type = (msg.type || '').toUpperCase();
    if (type === 'IMAGE' || msg.fileType?.startsWith('image/') || msg.thumbnailUrl) return 'Image';
    if (msg.fileUrl || msg.fileName || type === 'FILE') return msg.fileName || 'Attachment';
    return 'Message';
  }

  private decodeHtml(text: string): string {
    if (!text) return '';
    if (typeof document === 'undefined') return text;
    const doc = new DOMParser().parseFromString(text, 'text/html');
    return doc.documentElement.textContent || '';
  }

  private createLocalId(prefix: string): string {
    const bytes = new Uint32Array(2);
    globalThis.crypto?.getRandomValues(bytes);
    const suffix = Array.from(bytes, n => n.toString(36)).join('');
    return `${prefix}-${Date.now()}-${suffix}`;
  }

  private isGenericUserLabel(name: string, userId?: string): boolean {
    const normalized = name.trim();
    return !normalized
      || normalized === '?'
      || normalized.toLowerCase() === 'unknown'
      || /^user\s*#?\d+$/i.test(normalized)
      || (!!userId && normalized === userId);
  }

  private isCurrentUserLabel(name?: string): boolean {
    const normalized = (name || '').trim().toLowerCase();
    const current = this.user;
    if (!normalized || !current) return false;
    return [current.fullName, current.username]
      .filter(Boolean)
      .some(value => String(value).trim().toLowerCase() === normalized);
  }
}
