import { Component, OnInit, OnDestroy, signal, inject, ChangeDetectionStrategy, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AuthService } from '../../services/auth.service';
import { ChatService, Member, Message, Room } from '../../services/chat.service';
import { PaymentService } from '../../services/payment.service';
import { ApiService } from '../../services/api.service';
import { WebSocketService } from '../../services/websocket.service';
import { ToastService } from '../../services/toast.service';
import { SidebarComponent } from './sidebar.component';
import { ChatAreaComponent } from '../chat/chat-area.component';
import { EmptyStateComponent } from '../chat/empty-state.component';
import { RateLimitToastComponent } from '../chat/rate-limit-toast.component';
import { FormsModule } from '@angular/forms';
import { cleanAvatarUrl } from '../../core/avatar-url';

@Component({
  selector: 'app-chat-layout',
  standalone: true,
  imports: [CommonModule, SidebarComponent, ChatAreaComponent, EmptyStateComponent, RateLimitToastComponent, FormsModule],
  templateUrl: './chat-layout.component.html',
  styleUrl: './chat-layout.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    style: 'display: flex; flex: 1; min-height: 0;'
  }
})
export class ChatLayoutComponent implements OnInit, OnDestroy {
  private auth = inject(AuthService);
  private chatService = inject(ChatService);
  private paymentService = inject(PaymentService);
  private api = inject(ApiService);
  private ws = inject(WebSocketService);
  private toast = inject(ToastService);

  wsConnected = signal(false);
  private pingInterval: any;
  private broadcastPollInterval: any;
  private unsubscribeState?: () => void;
  private seenPlatformBroadcasts = new Set<string>();
  private lastPlatformBroadcastCheck?: string;

  ngOnInit() {
    const user = this.auth.user();
    if (!user) return;

    this.paymentService.fetchSubscription();

    this.unsubscribeState = this.ws.onStateChange(connected => {
      this.wsConnected.set(connected);
      if (connected) this.api.setOnline(user.userId).catch(() => {});
    });

    this.refreshRooms(user.userId);

    this.api.getWsUnreadCounts(user.userId)
      .then(counts => this.chatService.setUnreadCounts(counts))
      .catch(() => {});

    this.ws.subscribeToPresence(p => {
      if (p.status === 'ONLINE') this.chatService.setOnline(p.userId);
      else this.chatService.setOffline(p.userId);
    });

    this.ws.subscribeToPersonal(user.userId, msg => {
      this.chatService.addMessage(msg.roomId, msg);
      const roomExists = this.chatService.rooms().find(r => r.roomId === msg.roomId);
      if (!roomExists) {
        this.refreshRooms(user.userId);
      }
      if (String(msg.senderId) !== String(user.userId) && (this.chatService.activeRoomId() !== msg.roomId || document.hidden)) {
        this.chatService.incrementUnread(msg.roomId);
      }
    });

    this.ws.subscribeToNotifications(user.userId, notif => {
      this.addNotificationToAlerts(notif);
      const type = String(notif?.type || '').toUpperCase();
      if (type === 'NEW_MESSAGE' && notif.roomId) {
        if (this.chatService.activeRoomId() !== notif.roomId || document.hidden) {
          this.chatService.incrementUnread(notif.roomId);
        }
      } else if (type === 'ROOM_CREATED') {
        this.refreshRooms(user.userId);
      }
    });

    this.ws.subscribeToErrors(user.userId, err => {
      const message = err?.message || 'Message could not be sent. Please try again.';
      this.toast.addToast(message, err?.reason === 'RATE_LIMIT' ? 'warning' : 'danger');
      if (err?.reason === 'RATE_LIMIT' || /limit|slow down/i.test(message)) {
        window.dispatchEvent(new Event('rateLimitHit'));
      }
    });

    this.ws.subscribeToPlatformBroadcast(event => this.showPlatformBroadcast(event));

    const token = this.auth.token();
    if (token) {
      this.ws.connect(token).catch(() => {
        this.wsConnected.set(false);
        this.toast.addToast('Realtime connection is reconnecting.', 'warning', 3500);
      });
    }

    this.pingInterval = setInterval(() => {
      this.api.ping(user.userId).catch(() => {});
    }, 60_000);

    this.fetchRecentPlatformBroadcasts();
    this.broadcastPollInterval = setInterval(() => {
      this.fetchRecentPlatformBroadcasts();
    }, 30_000);
  }

  ngOnDestroy() {
    const user = this.auth.user();
    if (user) this.api.setOffline(user.userId).catch(() => {});
    this.ws.disconnect();
    this.unsubscribeState?.();
    clearInterval(this.pingInterval);
    clearInterval(this.broadcastPollInterval);
  }

  get activeRoomId() { return this.chatService.activeRoomId(); }
  get sidebarOpen() { return this.chatService.sidebarOpen(); }
  get roomModal() { return this.chatService.roomCreationModal(); }

  @ViewChild(SidebarComponent) sidebar!: SidebarComponent;

  closeSidebar() { this.chatService.closeSidebar(); }
  closeRoomModal() {
    this.chatService.closeRoomCreation();
    this.sidebar?.resetRoomCreationForm();
  }

  handleCreate() {
    if (this.roomModal.tab === 'dm') this.sidebar.createNewChat();
    else this.sidebar.createNewGroup();
  }

  private refreshRooms(userId: string) {
    this.api.getUserRooms(userId)
      .then(rooms => {
        const sorted = this.sortRooms(rooms || []);
        this.chatService.setRooms(sorted);
        this.prefetchDmMembers(sorted);
        this.hydrateRoomPreviews(sorted);
      })
      .catch(() => {});
  }

  private addNotificationToAlerts(notification: any) {
    if (this.sidebar) {
      this.sidebar.addRealtimeNotification(notification);
      return;
    }
    setTimeout(() => this.sidebar?.addRealtimeNotification(notification), 0);
  }

  private async fetchRecentPlatformBroadcasts() {
    const since = this.lastPlatformBroadcastCheck;
    try {
      const data = await this.api.getPlatformBroadcasts(20, since);
      const broadcasts = Array.isArray(data) ? data : data?.broadcasts || [];
      this.lastPlatformBroadcastCheck = new Date().toISOString();
      for (const event of [...broadcasts].reverse()) {
        this.showPlatformBroadcast(event);
      }
    } catch {
      this.lastPlatformBroadcastCheck ||= new Date().toISOString();
    }
  }

  private showPlatformBroadcast(event: any) {
    const id = this.platformBroadcastId(event);
    if (id && this.seenPlatformBroadcasts.has(id)) return;
    if (id) {
      this.seenPlatformBroadcasts.add(id);
      if (this.seenPlatformBroadcasts.size > 100) {
        const first = this.seenPlatformBroadcasts.values().next().value;
        if (first) this.seenPlatformBroadcasts.delete(first);
      }
    }

    const title = event?.title ? `${event.title}: ` : '';
    const message = event?.message || 'Platform update';
    this.toast.addToast(title + message, 'info', 9000);
    this.addNotificationToAlerts({
      id: id || `broadcast-${Date.now()}`,
      type: 'PLATFORM_BROADCAST',
      title: event?.title || 'ConnectHub update',
      message,
      createdAt: event?.sentAt || event?.createdAt || new Date().toISOString(),
      read: false,
    });
  }

  private platformBroadcastId(event: any): string {
    return String(event?.broadcastId || event?.id || `${event?.sentAt || ''}:${event?.title || ''}:${event?.message || ''}`);
  }

  private sortRooms(rooms: Room[]): Room[] {
    return [...rooms].sort((a: any, b: any) =>
      new Date(b.lastMessageAt || 0).getTime() - new Date(a.lastMessageAt || 0).getTime()
    );
  }

  private prefetchDmMembers(rooms: Room[]) {
    for (const room of rooms) {
      if (room.type !== 'DM') continue;
      if ((this.chatService.members()[room.roomId] || []).length > 0) continue;

      this.api.getRoomMembers(room.roomId)
        .then(members => this.enrichRoomMembers(members))
        .then(members => this.chatService.setMembers(room.roomId, members))
        .catch(() => {});
    }
  }

  private hydrateRoomPreviews(rooms: Room[]) {
    for (const room of rooms) {
      if (room.lastMessage || !room.lastMessageAt) continue;

      this.api.getMessages(room.roomId, undefined, 1)
        .then(data => {
          const list = data?.content || data;
          const latest = Array.isArray(list) ? list[0] as Message | undefined : undefined;
          if (latest) this.chatService.updateLatestPreview(room.roomId, [latest]);
        })
        .catch(() => {});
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
}
