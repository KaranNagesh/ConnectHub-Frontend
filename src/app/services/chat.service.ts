import { Injectable, signal, computed } from '@angular/core';

export interface Room {
  roomId: string;
  name: string;
  type: 'DM' | 'GROUP' | 'PUBLIC';
  description?: string;
  avatarUrl?: string;
  lastMessageAt?: string;
  lastMessage?: string;
  ownerId?: string;
  createdById?: string;
  pinnedMessageId?: string;
  maxMembers?: number;
}

export interface Message {
  messageId?: string;
  roomId: string;
  senderId: string;
  senderName?: string;
  senderAvatarUrl?: string;
  content: string;
  type?: string;
  mediaId?: string;
  fileUrl?: string;
  thumbnailUrl?: string;
  fileType?: string;
  fileName?: string;
  fileSize?: number;
  timestamp: string;
  sentAt?: string;
  deliveryStatus?: 'SENT' | 'DELIVERED' | 'READ' | string;
  isEdited?: boolean;
  isDeleted?: boolean;
  replyToId?: string;
  replyToContent?: string;
  replyToSenderName?: string;
}

export interface Member {
  userId: string;
  username: string;
  fullName?: string;
  avatarUrl?: string;
  role?: string;
  muted?: boolean;
  online?: boolean;
  status?: string;
  lastSeenAt?: string;
}

export interface TypingUser {
  username: string;
  timestamp: number;
}

export interface Reaction {
  userId: string;
  emoji: string;
}

function normalizeMessage(msg: Message & {
  sentAt?: string;
  replyToMessageId?: string;
  replyToMessageContent?: string;
  replyToSenderUsername?: string;
  mediaUrl?: string;
  url?: string;
  mediaId?: string;
  originalName?: string;
  filename?: string;
  mimeType?: string;
  sizeKb?: number;
  senderUsername?: string;
  senderAvatarUrl?: string;
}): Message {
  // Backend sends numeric epoch millis for `timestamp` on live WS events
  let ts = (msg as any).timestamp;
  if (typeof ts === 'number') {
    ts = new Date(ts).toISOString();
  }
  return {
    ...msg,
    // Ensure IDs are strings for reliable comparison
    senderId: msg.senderId != null ? String(msg.senderId) : msg.senderId,
    roomId: msg.roomId != null ? String(msg.roomId) : msg.roomId,
    // senderUsername -> senderName (WebSocket payload field name differs from REST).
    // Keep this empty when REST only gives senderId; room member profiles can then
    // fill in the real display name instead of freezing "User 25" in the UI.
    senderName: msg.senderName || msg.senderUsername || '',
    timestamp: ts || msg.sentAt || new Date().toISOString(),
    replyToId: msg.replyToId || msg.replyToMessageId,
    replyToContent: msg.replyToContent || msg.replyToMessageContent || (msg as any).quotedContent || (msg as any).parentContent,
    replyToSenderName: msg.replyToSenderName || msg.replyToSenderUsername || (msg as any).quotedSenderName || (msg as any).parentSenderName,
    mediaId: msg.mediaId || (msg as any).id,
    fileUrl: msg.fileUrl || msg.mediaUrl || msg.url,
    thumbnailUrl: msg.thumbnailUrl,
    fileName: msg.fileName || msg.originalName || msg.filename,
    fileType: msg.fileType || msg.mimeType,
    fileSize: msg.fileSize ?? (msg.sizeKb != null ? Number(msg.sizeKb) * 1024 : undefined),
  };
}

function decodeHtml(text: string): string {
  if (!text) return '';
  if (typeof document === 'undefined') return text;
  const doc = new DOMParser().parseFromString(text, 'text/html');
  return doc.documentElement.textContent || '';
}

function previewForMessage(msg: Message): string {
  const content = decodeHtml(msg.content || '').trim();
  const type = (msg.type || '').toUpperCase();

  if (type === 'IMAGE' || msg.fileType?.startsWith('image/') || msg.thumbnailUrl) {
    return content && content !== (msg.fileName || '') ? content : 'Image';
  }
  if (msg.fileUrl || msg.fileName || type === 'FILE') return msg.fileName || 'Attachment';
  if (content) return content;
  return 'Message';
}

function hydrateReplyContexts(messages: Message[]): Message[] {
  const byId = new Map<string, Message>();
  for (const msg of messages) {
    if (msg.messageId) byId.set(String(msg.messageId), msg);
  }

  return messages.map(msg => {
    const replyId = msg.replyToId ? String(msg.replyToId) : '';
    if (!replyId || (msg.replyToContent && msg.replyToSenderName)) return msg;

    const original = byId.get(replyId);
    if (!original) return msg;

    return {
      ...msg,
      replyToContent: msg.replyToContent || previewForMessage(original),
      replyToSenderName: msg.replyToSenderName || original.senderName || (original.senderId ? `User ${original.senderId}` : 'User'),
    };
  });
}

@Injectable({ providedIn: 'root' })
export class ChatService {
  private _rooms = signal<Room[]>([]);
  private _activeRoomId = signal<string | null>(null);
  private _messages = signal<Record<string, Message[]>>({});
  private _typingUsers = signal<Record<string, Record<string, TypingUser>>>({});
  private _onlineUsers = signal<Set<string>>(new Set());
  private _members = signal<Record<string, Member[]>>({});
  private _unreadCounts = signal<Record<string, number>>({});
  private _messageReactions = signal<Record<string, Reaction[]>>({});
  private _sidebarOpen = signal<boolean>(false);
  private _roomCreationModal = signal<{ open: boolean; tab: 'dm' | 'group' }>({ open: false, tab: 'dm' });

  readonly rooms = this._rooms.asReadonly();
  readonly activeRoomId = this._activeRoomId.asReadonly();
  readonly messages = this._messages.asReadonly();
  readonly typingUsers = this._typingUsers.asReadonly();
  readonly onlineUsers = this._onlineUsers.asReadonly();
  readonly members = this._members.asReadonly();
  readonly unreadCounts = this._unreadCounts.asReadonly();
  readonly messageReactions = this._messageReactions.asReadonly();
  readonly sidebarOpen = this._sidebarOpen.asReadonly();
  readonly roomCreationModal = this._roomCreationModal.asReadonly();

  readonly activeRoom = computed(() => {
    const id = this._activeRoomId();
    return id ? this._rooms().find(r => r.roomId === id) ?? null : null;
  });

  setRooms(rooms: Room[]): void {
    const existing = new Map(this._rooms().map(r => [String(r.roomId), r]));
    this._rooms.set((rooms || []).map(r => {
      const id = r.roomId != null ? String(r.roomId) : r.roomId;
      const cached = existing.get(String(id));
      return {
        ...r,
        roomId: id,
        ownerId: r.ownerId != null ? String(r.ownerId) : r.ownerId,
        createdById: r.createdById != null ? String(r.createdById) : r.createdById,
        lastMessage: r.lastMessage || (r as any).latestMessage || (r as any).lastMessageContent || cached?.lastMessage,
        lastMessageAt: r.lastMessageAt || (r as any).latestMessageAt || cached?.lastMessageAt,
      };
    }));
  }

  setActiveRoom(roomId: string | null): void { this._activeRoomId.set(roomId); }

  addRoom(room: Room): void {
    const normalized = {
      ...room,
      roomId: room.roomId != null ? String(room.roomId) : room.roomId,
      ownerId: room.ownerId != null ? String(room.ownerId) : room.ownerId,
      createdById: room.createdById != null ? String(room.createdById) : room.createdById,
    };
    this._rooms.update(r => [normalized, ...r.filter(x => x.roomId !== normalized.roomId)]);
  }

  updateRoom(roomId: string, updates: Partial<Room>): void {
    this._rooms.update(rooms => rooms.map(r => r.roomId === roomId ? { ...r, ...updates } : r));
  }

  removeRoom(roomId: string): void {
    this._rooms.update(rooms => rooms.filter(r => r.roomId !== roomId));
    this._messages.update(state => {
      const next = { ...state };
      delete next[roomId];
      return next;
    });
    if (this._activeRoomId() === roomId) this._activeRoomId.set(null);
  }

  setMessages(roomId: string, msgs: Message[]): void {
    const normalized = hydrateReplyContexts(msgs.map(msg => normalizeMessage(msg as any)));
    this._messages.update(m => ({ ...m, [roomId]: normalized }));
    this.updateLatestPreview(roomId, normalized);
  }

  addMessage(roomId: string, msg: Message): void {
    const normalized = normalizeMessage(msg as any);
    this._messages.update(state => {
      const existing = state[roomId] || [];
      const isDup = existing.find(m =>
        (m.messageId && m.messageId === normalized.messageId) ||
        (!m.messageId && m.timestamp === normalized.timestamp && m.senderId === normalized.senderId)
      );
      if (isDup) return state;
      return { ...state, [roomId]: hydrateReplyContexts([...existing, normalized]) };
    });
    this._rooms.update(rooms =>
      rooms
        .map(r => r.roomId === roomId ? { ...r, lastMessage: previewForMessage(normalized), lastMessageAt: normalized.timestamp } : r)
        .sort((a, b) => new Date(b.lastMessageAt || 0).getTime() - new Date(a.lastMessageAt || 0).getTime())
    );
  }

  updateLatestPreview(roomId: string, messages?: Message[]): void {
    const list = (messages || this._messages()[roomId] || []).map(msg => normalizeMessage(msg as any));
    const latest = [...list].reverse().find(m => !m.isDeleted);

    this._rooms.update(rooms =>
      rooms
        .map(r => {
          if (r.roomId !== roomId) return r;
          if (!latest) return { ...r, lastMessage: undefined, lastMessageAt: undefined };
          return {
            ...r,
            lastMessage: previewForMessage(latest),
            lastMessageAt: latest.timestamp || latest.sentAt || r.lastMessageAt,
          };
        })
        .sort((a, b) => new Date(b.lastMessageAt || 0).getTime() - new Date(a.lastMessageAt || 0).getTime())
    );
  }

  prependMessages(roomId: string, msgs: Message[]): void {
    this._messages.update(state => {
      const merged = [...msgs.map(msg => normalizeMessage(msg as any)), ...(state[roomId] || [])];
      return { ...state, [roomId]: hydrateReplyContexts(merged) };
    });
  }

  editMessage(roomId: string, msgId: string, newContent: string): void {
    this._messages.update(state => ({
      ...state,
      [roomId]: (state[roomId] || []).map(m =>
        m.messageId === msgId ? { ...m, content: newContent, isEdited: true } : m
      )
    }));
    this.updateLatestPreview(roomId);
  }

  deleteMessage(roomId: string, msgId: string): void {
    this._messages.update(state => ({
      ...state,
      [roomId]: (state[roomId] || []).map(m =>
        m.messageId === msgId ? { ...m, content: '[Message deleted]', isDeleted: true } : m
      )
    }));
    this.updateLatestPreview(roomId);
  }

  updateMessageStatus(roomId: string, upToMessageId: string | undefined, status: string): void {
    this._messages.update(state => {
      const list = state[roomId] || [];
      if (!list.length) return state;
      let done = false;
      const next = list.map(m => {
        const shouldUpdate = !upToMessageId || !done;
        if (upToMessageId && m.messageId === upToMessageId) done = true;
        return shouldUpdate ? { ...m, deliveryStatus: status } : m;
      });
      return { ...state, [roomId]: next };
    });
  }

  /** Remove an optimistic placeholder bubble once the WS echo with the real ID arrives. */
  removeOptimisticMessage(roomId: string, senderId: string, content: string): void {
    this._messages.update(state => ({
      ...state,
      [roomId]: (state[roomId] || []).filter(m =>
        !(m.messageId?.startsWith('opt-') && String(m.senderId) === senderId && m.content === content)
      )
    }));
  }

  setTypingUser(roomId: string, userId: string, username: string): void {
    this._typingUsers.update(state => ({
      ...state,
      [roomId]: { ...(state[roomId] || {}), [userId]: { username, timestamp: Date.now() } }
    }));
  }

  removeTypingUser(roomId: string, userId: string): void {
    this._typingUsers.update(state => {
      const room = { ...(state[roomId] || {}) };
      delete room[userId];
      return { ...state, [roomId]: room };
    });
  }

  setOnline(userId: string): void {
    this._onlineUsers.update(set => new Set([...set, userId]));
  }

  setOffline(userId: string): void {
    this._onlineUsers.update(set => {
      const next = new Set(set);
      next.delete(userId);
      return next;
    });
  }

  setMembers(roomId: string, members: Member[]): void {
    this._members.update(m => ({
      ...m,
      [roomId]: (members || []).map(member => ({
        ...member,
        userId: member.userId != null ? String(member.userId) : member.userId,
      })),
    }));
  }

  setUnreadCounts(counts: Record<string, number>): void {
    this._unreadCounts.set(counts);
  }

  incrementUnread(roomId: string): void {
    this._unreadCounts.update(c => ({ ...c, [roomId]: (c[roomId] || 0) + 1 }));
  }

  clearUnread(roomId: string): void {
    this._unreadCounts.update(c => ({ ...c, [roomId]: 0 }));
  }

  setReactions(messageId: string, reactions: Reaction[]): void {
    this._messageReactions.update(r => ({ ...r, [messageId]: reactions }));
  }

  addReaction(messageId: string, reaction: Reaction): void {
    this._messageReactions.update(state => {
      const existing = state[messageId] || [];
      const filtered = existing.filter(r => !(r.userId === reaction.userId && r.emoji === reaction.emoji));
      return { ...state, [messageId]: [...filtered, reaction] };
    });
  }

  removeReaction(messageId: string, userId: string, emoji: string): void {
    this._messageReactions.update(state => ({
      ...state,
      [messageId]: (state[messageId] || []).filter(r => !(r.userId === userId && r.emoji === emoji))
    }));
  }

  openSidebar(): void { this._sidebarOpen.set(true); }
  closeSidebar(): void { this._sidebarOpen.set(false); }

  openRoomCreation(tab: 'dm' | 'group' = 'dm'): void { this._roomCreationModal.set({ open: true, tab }); }
  closeRoomCreation(): void { this._roomCreationModal.set({ open: false, tab: 'dm' }); }
}
