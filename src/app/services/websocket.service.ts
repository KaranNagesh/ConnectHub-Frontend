import { Injectable } from '@angular/core';
import { Client, IMessage, StompSubscription } from '@stomp/stompjs';
import SockJS from 'sockjs-client/dist/sockjs';
import { environment } from '../../environments/environment';

const WS_ENDPOINT = environment.production ? environment.wsEndpoint : '/ws';

type RoomCallbacks = {
  onMessage?: (msg: any) => void;
  onTyping?: (data: any) => void;
  onRead?: (data: any) => void;
  onEdit?: (data: any) => void;
  onDelete?: (data: any) => void;
  onReaction?: (data: any) => void;
};

@Injectable({ providedIn: 'root' })
export class WebSocketService {
  private client: Client | null = null;
  private roomSubscriptions = new Map<string, StompSubscription[]>();
  private roomCallbacks = new Map<string, RoomCallbacks>();
  private presenceCallbacks = new Set<(data: any) => void>();
  private presenceSubscriptions: StompSubscription[] = [];
  private personalCallbacks = new Map<string, (msg: any) => void>();
  private personalSubscriptions = new Map<string, StompSubscription[]>();
  private notificationCallbacks = new Map<string, (notif: any) => void>();
  private notificationSubscriptions = new Map<string, StompSubscription>();
  private errorCallbacks = new Map<string, (error: any) => void>();
  private errorSubscriptions = new Map<string, StompSubscription>();
  private platformBroadcastCallbacks = new Set<(event: any) => void>();
  private platformBroadcastSubscription?: StompSubscription;
  private recentPlatformBroadcastIds: string[] = [];
  private stateListeners = new Set<(connected: boolean) => void>();
  connected = false;
  private _token: string | null = null;
  private _connectPromise: Promise<void> | null = null;
  private pendingFrames: Array<{ destination: string; body: string }> = [];

  connect(token: string): Promise<void> {
    this._token = token || this.currentToken();
    if (this.client?.active) {
      this.refreshConnectHeaders();
      return this.connected ? Promise.resolve() : (this._connectPromise ?? Promise.resolve());
    }
    if (this._connectPromise) return this._connectPromise;

    this._connectPromise = new Promise((resolve, reject) => {
      let settled = false;
      this.client = new Client({
        webSocketFactory: () => new SockJS(WS_ENDPOINT),
        connectHeaders: this.buildConnectHeaders(),
        beforeConnect: () => this.refreshConnectHeaders(),
        reconnectDelay: 5000,
        onConnect: () => {
          this.connected = true;
          this.stateListeners.forEach(l => l(true));
          this.restoreSubscriptions();
          this.flushPendingFrames();
          if (!settled) {
            settled = true;
            resolve();
          }
        },
        onDisconnect: () => {
          this.connected = false;
          this.stateListeners.forEach(l => l(false));
        },
        onWebSocketClose: () => {
          this.connected = false;
          this.stateListeners.forEach(l => l(false));
        },
        onStompError: (frame) => {
          const message = frame.headers?.message || 'STOMP error';
          this.connected = false;
          this.stateListeners.forEach(l => l(false));
          if (!settled) {
            settled = true;
            reject(new Error(message));
          }
        },
      });
      this.client.activate();
    });
    this._connectPromise.then(
      () => { this._connectPromise = null; },
      () => { this._connectPromise = null; }
    );
    return this._connectPromise;
  }

  private currentToken(): string | null {
    return localStorage.getItem('accessToken') || this._token;
  }

  private buildConnectHeaders(): Record<string, string> {
    const latest = this.currentToken();
    this._token = latest;
    return latest ? { Authorization: 'Bearer ' + latest } : {};
  }

  private refreshConnectHeaders(): void {
    if (!this.client) return;
    this.client.connectHeaders = this.buildConnectHeaders();
  }

  disconnect(): void {
    this.client?.deactivate();
    this.client = null;
    this.connected = false;
    this._connectPromise = null;
    this.roomSubscriptions.clear();
    this.presenceSubscriptions = [];
    this.personalSubscriptions.clear();
    this.notificationSubscriptions.clear();
    this.errorSubscriptions.clear();
    this.platformBroadcastSubscription = undefined;
  }

  onStateChange(listener: (connected: boolean) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  subscribeToRoom(roomId: string, callbacks: RoomCallbacks): void {
    this.roomCallbacks.set(roomId, callbacks);
    if (!this.connected || !this.client) return;
    if (this.roomSubscriptions.has(roomId)) return; // Already subscribed
    this.doSubscribeRoom(roomId);
  }

  unsubscribeFromRoom(roomId: string): void {
    const subs = this.roomSubscriptions.get(roomId) || [];
    subs.forEach(s => { try { s.unsubscribe(); } catch {} });
    this.roomSubscriptions.delete(roomId);
    this.roomCallbacks.delete(roomId);
  }

  sendMessage(roomId: string, payload: any): void {
    const { fileUrl, replyToId, ...rest } = payload || {};
    this.publish('/app/chat.send', {
      ...rest,
      roomId,
      mediaUrl: rest.mediaUrl ?? fileUrl,
      replyToMessageId: rest.replyToMessageId ?? replyToId,
    });
  }

  sendTyping(roomId: string, userId: string, username: string): void {
    this.publish('/app/chat.typing', { roomId, userId, username, typing: true });
  }

  sendRead(roomId: string, userId: string, upToMessageId?: string): void {
    this.publish('/app/chat.read', { roomId, userId, upToMessageId });
  }

  sendEditMessage(roomId: string, messageId: string, content: string): void {
    this.publish('/app/chat.edit', { roomId, messageId, newContent: content });
  }

  sendDeleteMessage(roomId: string, messageId: string): void {
    this.publish('/app/chat.delete', { roomId, messageId });
  }

  sendReaction(roomId: string, messageId: string, emoji: string, action: 'ADD' | 'REMOVE'): void {
    this.publish('/app/chat.react', { roomId, messageId, emoji, action });
  }

  subscribeToPresence(cb: (data: any) => void): void {
    this.presenceCallbacks.add(cb);
    if (this.connected && this.client) {
      const sub = this.client.subscribe('/topic/presence', (msg: IMessage) => {
        try { cb(JSON.parse(msg.body)); } catch {}
      });
      this.presenceSubscriptions.push(sub);
    }
  }

  subscribeToPersonal(userId: string, cb: (msg: any) => void): void {
    this.personalCallbacks.set(userId, cb);
    if (this.connected && this.client) {
      this.doSubscribePersonal(userId);
    }
  }

  subscribeToNotifications(userId: string, cb: (notif: any) => void): void {
    this.notificationCallbacks.set(userId, cb);
    if (this.connected && this.client) {
      this.doSubscribeNotification(userId);
    }
  }

  subscribeToErrors(userId: string, cb: (error: any) => void): void {
    this.errorCallbacks.set(userId, cb);
    if (this.connected && this.client) {
      this.doSubscribeError(userId);
    }
  }

  subscribeToPlatformBroadcast(cb: (event: any) => void): void {
    this.platformBroadcastCallbacks.add(cb);
    if (this.connected && this.client) this.doSubscribePlatformBroadcast();
  }

  private doSubscribeRoom(roomId: string): void {
    const cbs = this.roomCallbacks.get(roomId);
    if (!cbs || !this.client) return;
    const topics: Record<string, (body: any) => void> = {
      [`/topic/room/${roomId}`]: b => cbs.onMessage?.(b),
      [`/topic/room/${roomId}/messages`]: b => cbs.onMessage?.(b),
      [`/topic/room/${roomId}/typing`]: b => cbs.onTyping?.(b),
      [`/topic/room/${roomId}/read`]: b => cbs.onRead?.(b),
      [`/topic/room/${roomId}/edit`]: b => cbs.onEdit?.(b),
      [`/topic/room/${roomId}/delete`]: b => cbs.onDelete?.(b),
      [`/topic/room/${roomId}/reactions`]: b => cbs.onReaction?.(b),
    };
    const subs: StompSubscription[] = [];
    for (const [dest, handler] of Object.entries(topics)) {
      const sub = this.client.subscribe(dest, (msg: IMessage) => {
        try { handler(JSON.parse(msg.body)); } catch {}
      });
      subs.push(sub);
    }
    this.roomSubscriptions.set(roomId, subs);
  }

  private doSubscribePersonal(userId: string): void {
    const cb = this.personalCallbacks.get(userId);
    if (!cb || !this.client) return;
    (this.personalSubscriptions.get(userId) || []).forEach(s => {
      try { s.unsubscribe(); } catch {}
    });
    const subs: StompSubscription[] = [];
    const dest = '/user/queue/messages';
    const sub = this.client.subscribe(dest, (msg: IMessage) => {
      try { cb(JSON.parse(msg.body)); } catch {}
    });
    subs.push(sub);
    this.personalSubscriptions.set(userId, subs);
  }

  private doSubscribeNotification(userId: string): void {
    const cb = this.notificationCallbacks.get(userId);
    if (!cb || !this.client) return;
    try { this.notificationSubscriptions.get(userId)?.unsubscribe(); } catch {}
    const dest = '/user/queue/notifications';
    const sub = this.client.subscribe(dest, (msg: IMessage) => {
      try { cb(JSON.parse(msg.body)); } catch {}
    });
    this.notificationSubscriptions.set(userId, sub);
  }

  private doSubscribeError(userId: string): void {
    const cb = this.errorCallbacks.get(userId);
    if (!cb || !this.client) return;
    try { this.errorSubscriptions.get(userId)?.unsubscribe(); } catch {}
    const sub = this.client.subscribe('/user/queue/errors', (msg: IMessage) => {
      try { cb(JSON.parse(msg.body)); } catch {}
    });
    this.errorSubscriptions.set(userId, sub);
  }

  private doSubscribePlatformBroadcast(): void {
    if (!this.client || this.platformBroadcastSubscription) return;
    this.platformBroadcastSubscription = this.client.subscribe('/topic/platform/broadcast', (msg: IMessage) => {
      try {
        const body = JSON.parse(msg.body);
        if (this.isDuplicatePlatformBroadcast(body)) return;
        this.platformBroadcastCallbacks.forEach(cb => cb(body));
      } catch {}
    });
  }

  private isDuplicatePlatformBroadcast(event: any): boolean {
    const id = event?.broadcastId || event?.id;
    if (!id) return false;
    const key = String(id);
    if (this.recentPlatformBroadcastIds.includes(key)) return true;
    this.recentPlatformBroadcastIds.push(key);
    if (this.recentPlatformBroadcastIds.length > 50) this.recentPlatformBroadcastIds.shift();
    return false;
  }

  private restoreSubscriptions(): void {
    for (const roomId of this.roomCallbacks.keys()) this.doSubscribeRoom(roomId);
    for (const cb of this.presenceCallbacks) {
      const sub = this.client!.subscribe('/topic/presence', (msg: IMessage) => {
        try { cb(JSON.parse(msg.body)); } catch {}
      });
      this.presenceSubscriptions.push(sub);
    }
    for (const userId of this.personalCallbacks.keys()) this.doSubscribePersonal(userId);
    for (const userId of this.notificationCallbacks.keys()) this.doSubscribeNotification(userId);
    for (const userId of this.errorCallbacks.keys()) this.doSubscribeError(userId);
    this.platformBroadcastSubscription = undefined;
    if (this.platformBroadcastCallbacks.size > 0) this.doSubscribePlatformBroadcast();
  }

  private publish(destination: string, payload: any): void {
    const frame = { destination, body: JSON.stringify(payload ?? {}) };
    if (this.connected && this.client?.active) {
      this.client.publish(frame);
      return;
    }
    this.pendingFrames.push(frame);
    if (this.pendingFrames.length > 100) this.pendingFrames.shift();
  }

  private flushPendingFrames(): void {
    if (!this.client?.active) return;
    const frames = [...this.pendingFrames];
    this.pendingFrames = [];
    for (const frame of frames) this.client.publish(frame);
  }
}
