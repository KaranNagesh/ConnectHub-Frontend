import { Component, Input, signal, inject, OnInit, OnDestroy, computed, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { ChatService, Member, Room } from '../../services/chat.service';
import { PaymentService } from '../../services/payment.service';
import { ApiService } from '../../services/api.service';
import { ToastService } from '../../services/toast.service';
import { ThemeToggleComponent } from './theme-toggle.component';
import { cleanAvatarUrl } from '../../core/avatar-url';
import {
  formatDistanceToNowStrict, isToday, isYesterday, format
} from 'date-fns';

function formatRelative(dateStr: string | undefined): string {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return '';
  if (isToday(date)) return format(date, 'h:mm a');
  if (isYesterday(date)) return 'Yesterday';
  const diff = (Date.now() - date.getTime()) / 86400000;
  if (diff < 7) return formatDistanceToNowStrict(date, { addSuffix: false }) + ' ago';
  return format(date, 'MMM d');
}

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, FormsModule, ThemeToggleComponent],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    style: 'display: flex; flex: 1; min-height: 0;'
  }
})
export class SidebarComponent implements OnInit, OnDestroy {
  @Input() wsConnected = false;

  private router = inject(Router);
  private auth = inject(AuthService);
  public chatService = inject(ChatService);
  private paymentService = inject(PaymentService);
  private api = inject(ApiService);
  private toast = inject(ToastService);

  search = '';
  showProfile = signal(false);
  showNotifications = signal(false);
  menuOpen = signal(false);
  showUpgradeModal = signal(false);
  searchResults = signal<any[]>([]);
  isSearching = signal(false);
  notifications = signal<any[]>([]);
  notificationsLoading = signal(false);
  profileSaving = signal(false);
  avatarUploading = signal(false);
  passwordSaving = signal(false);

  inputValue = '';
  groupName = '';
  groupUserQuery = '';
  groupSearchResults = signal<any[]>([]);
  groupSearching = signal(false);
  groupSelectedUsers = signal<any[]>([]);
  profileForm = { fullName: '', username: '', avatarUrl: '', bio: '', status: 'ONLINE' };
  passwordForm = { currentPassword: '', newPassword: '', confirmPassword: '' };

  async onSearchInput(val: string) {
    this.inputValue = val;
    if (val.length < 2) {
      this.searchResults.set([]);
      return;
    }
    this.isSearching.set(true);
    try {
      const users = await this.api.searchUsers(val);
      // Filter out self
      this.searchResults.set((users || [])
        .filter((u: any) => String(u.userId) !== String(this.user?.userId))
        .map((u: any) => ({ ...u, avatarUrl: cleanAvatarUrl(u.avatarUrl) })));
    } catch (e) {
      this.searchResults.set([]);
    } finally {
      this.isSearching.set(false);
    }
  }

  async createNewChat(targetUserId?: string) {
    const id = targetUserId || this.inputValue.trim();
    if (!id) {
      this.chatService.closeRoomCreation();
      return;
    }

    // Check if DM with this user already exists locally first
    const existing = this.rooms.find(r => 
      r.type === 'DM' && (r.name === `DM with ${id}` || r.name === id)
    );
    if (existing) {
      this.chatService.setActiveRoom(existing.roomId);
      this.chatService.closeRoomCreation();
      this.resetRoomCreationForm();
      return;
    }
    
    try {
      let finalUserId = id;
      if (Number.isNaN(Number(id))) {
        const users = await this.api.searchUsers(id);
        if (users && users.length > 0) {
          finalUserId = users[0].userId;
        } else {
          this.toast.addToast(`User "${id}" not found.`, 'warning');
          return;
        }
      }

      let roomName = `DM with ${id}`;
      try {
        const profile = await this.api.getPublicProfile(Number(finalUserId));
        if (profile) roomName = profile.fullName || profile.username;
      } catch {}

      const newRoom = await this.api.createRoom({
        type: 'DM',
        memberIds: [Number(finalUserId)],
        name: roomName
      });
      if (newRoom) {
        this.chatService.addRoom(newRoom);
        this.chatService.setActiveRoom(newRoom.roomId);
      }
    } catch (e: any) {
      this.toast.addToast(e?.message || 'Failed to create chat', 'danger');
    } finally {
      this.chatService.closeRoomCreation();
      this.resetRoomCreationForm();
    }
  }

  async createNewGroup() {
    const name = this.groupName.trim();
    const selectedUsers = this.groupSelectedUsers();
    if (!name) {
      this.toast.addToast('Group name is required.', 'warning');
      return;
    }
    if (selectedUsers.length === 0) {
      this.toast.addToast('Add at least one user to create a group.', 'warning');
      return;
    }
    try {
      const newRoom = await this.api.createRoom({
        type: 'GROUP',
        name: name,
        description: '',
        memberIds: selectedUsers.map(user => Number(user.userId))
      });
      if (newRoom) {
        this.chatService.addRoom(newRoom);
        this.chatService.setActiveRoom(newRoom.roomId);
      }
    } catch (e: any) {
      this.toast.addToast(e?.message || 'Failed to create group', 'danger');
    } finally {
      this.chatService.closeRoomCreation();
      this.resetRoomCreationForm();
    }
  }

  async onGroupUserSearch(val: string) {
    this.groupUserQuery = val;
    if (val.trim().length < 2) {
      this.groupSearchResults.set([]);
      return;
    }

    this.groupSearching.set(true);
    try {
      const selected = new Set(this.groupSelectedUsers().map(u => String(u.userId)));
      const users = await this.api.searchUsers(val.trim());
      this.groupSearchResults.set((users || [])
        .filter((u: any) => String(u.userId) !== String(this.user?.userId))
        .filter((u: any) => !selected.has(String(u.userId)))
        .map((u: any) => ({ ...u, avatarUrl: cleanAvatarUrl(u.avatarUrl) })));
    } catch {
      this.groupSearchResults.set([]);
    } finally {
      this.groupSearching.set(false);
    }
  }

  addGroupUser(user: any) {
    if (!user?.userId) return;
    const id = String(user.userId);
    if (this.groupSelectedUsers().some(u => String(u.userId) === id)) return;
    this.groupSelectedUsers.update(users => [...users, { ...user, avatarUrl: cleanAvatarUrl(user.avatarUrl) }]);
    this.groupUserQuery = '';
    this.groupSearchResults.set([]);
  }

  removeGroupUser(userId: string | number) {
    this.groupSelectedUsers.update(users => users.filter(user => String(user.userId) !== String(userId)));
  }

  resetRoomCreationForm() {
    this.inputValue = '';
    this.searchResults.set([]);
    this.isSearching.set(false);
    this.groupName = '';
    this.groupUserQuery = '';
    this.groupSearchResults.set([]);
    this.groupSearching.set(false);
    this.groupSelectedUsers.set([]);
  }

  private keyHandler = (e: KeyboardEvent) => {
    if (e.key === 'Escape') this.menuOpen.set(false);
  };

  ngOnInit() {
    window.addEventListener('keydown', this.keyHandler);
    this.loadNotifications();
  }

  ngOnDestroy() {
    window.removeEventListener('keydown', this.keyHandler);
  }

  get user() { return this.auth.user(); }
  get rooms() { return this.chatService.rooms(); }
  get activeRoomId() { return this.chatService.activeRoomId(); }
  get unreadCounts() { return this.chatService.unreadCounts(); }
  get subscription() { return this.paymentService.subscription(); }
  get hasProSubscription() { return this.paymentService.hasProSubscription; }

  filteredRooms = computed(() => {
    const q = (this.search || '').toLowerCase();
    const list = this.chatService.rooms() || [];
    return list.filter(r =>
      this.getRoomName(r).toLowerCase().includes(q) ||
      (r.description || '').toLowerCase().includes(q)
    );
  });

  handleRoomClick(roomId: string) {
    this.chatService.setActiveRoom(roomId);
    this.chatService.clearUnread(roomId);
    this.chatService.closeSidebar();
  }

  openProfile() {
    const user = this.user;
    if (!user) return;
    this.profileForm = {
      fullName: user.fullName || '',
      username: user.username || '',
      avatarUrl: user.avatarUrl || '',
      bio: user.bio || '',
      status: user.status || 'ONLINE',
    };
    this.showProfile.set(true);
  }

  async saveProfile() {
    const user = this.user;
    if (!user) return;
    this.profileSaving.set(true);
    try {
      const updated = await this.api.updateProfile(user.userId, {
        fullName: this.profileForm.fullName,
        username: this.profileForm.username,
        avatarUrl: cleanAvatarUrl(this.profileForm.avatarUrl) || '',
        bio: this.profileForm.bio,
      });
      await this.api.updateStatus(user.userId, this.profileForm.status).catch(() => {});
      this.auth.updateUser({ ...updated, status: this.profileForm.status });
      this.toast.addToast('Profile updated', 'success');
      this.showProfile.set(false);
    } catch (e: any) {
      this.toast.addToast(e.message || 'Failed to update profile', 'danger');
    } finally {
      this.profileSaving.set(false);
    }
  }

  async handleAvatarUpload(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const user = this.user;
    if (!user) return;

    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)) {
      this.toast.addToast('Choose a JPG, PNG, GIF, or WebP image.', 'warning');
      input.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      this.toast.addToast('Profile photo must be 5MB or smaller.', 'warning');
      input.value = '';
      return;
    }

    this.avatarUploading.set(true);
    try {
      const updated = await this.api.uploadProfileAvatar(user.userId, file);
      const avatarUrl = cleanAvatarUrl(updated.avatarUrl);
      this.profileForm.avatarUrl = avatarUrl || '';
      this.auth.updateUser({ ...updated, status: this.profileForm.status });
      this.toast.addToast('Profile photo uploaded', 'success');
    } catch (e: any) {
      this.toast.addToast(e?.message || 'Failed to upload profile photo', 'danger');
    } finally {
      this.avatarUploading.set(false);
      input.value = '';
    }
  }

  async changePassword() {
    const user = this.user;
    if (!user) return;
    if (this.passwordForm.newPassword !== this.passwordForm.confirmPassword) {
      this.toast.addToast('Passwords do not match', 'warning');
      return;
    }
    this.passwordSaving.set(true);
    try {
      await this.api.changePassword(user.userId, {
        currentPassword: this.passwordForm.currentPassword,
        newPassword: this.passwordForm.newPassword,
      });
      this.passwordForm = { currentPassword: '', newPassword: '', confirmPassword: '' };
      this.toast.addToast('Password changed', 'success');
    } catch (e: any) {
      this.toast.addToast(e.message || 'Password change failed', 'danger');
    } finally {
      this.passwordSaving.set(false);
    }
  }

  async loadNotifications() {
    const user = this.user;
    if (!user) return;
    this.notificationsLoading.set(true);
    try {
      const data = await this.api.getNotifications(user.userId);
      this.notifications.set(Array.isArray(data) ? data : []);
    } catch {
      this.notifications.set([]);
    } finally {
      this.notificationsLoading.set(false);
    }
  }

  addRealtimeNotification(notification: any) {
    if (!notification) return;
    const existingId = notification.notificationId || notification.id;
    const id = existingId || this.createLocalNotificationId();
    const normalized = {
      ...notification,
      id,
      read: notification.read ?? notification.isRead ?? false,
      isRead: notification.isRead ?? notification.read ?? false,
      createdAt: notification.createdAt || new Date().toISOString(),
    };

    this.notifications.update(list => {
      if (existingId && list.some(n => String(n.notificationId || n.id) === String(existingId))) {
        return list;
      }
      return [normalized, ...list].slice(0, 50);
    });
  }

  get unreadNotificationCount() {
    return this.notifications().filter(n => !n.read && !n.isRead).length;
  }

  async markNotificationRead(notification: any) {
    const id = notification.notificationId || notification.id;
    if (!id) return;
    try {
      if (!String(id).startsWith('local-')) {
        await this.api.markNotifRead(String(id));
      }
      this.notifications.update(list => list.map(n =>
        (n.notificationId || n.id) === id ? { ...n, read: true, isRead: true } : n
      ));
    } catch {}
  }

  async markAllNotificationsRead() {
    const user = this.user;
    if (!user) return;
    try {
      await this.api.markAllNotifsRead(user.userId);
      this.notifications.update(list => list.map(n => ({ ...n, read: true, isRead: true })));
    } catch {}
  }

  async handleLogout() {
    try { await this.api.logout(); } catch {}
    this.auth.clearAuth();
    this.router.navigate(['/login']);
  }

  formatRelative = formatRelative;

  getRoomName(room: Room): string {
    if (room.type === 'DM') {
      const other = this.getDmOtherMember(room);
      if (other) return this.memberDisplayName(other);
    }
    if (room.type === 'DM' && room.name?.startsWith('DM with ')) {
      return room.name.substring(8);
    }
    if (room.type === 'DM' && this.isCurrentUserLabel(room.name)) {
      return 'Direct Message';
    }
    return room.name || 'Unnamed Room';
  }

  getRoomInitial(room: Room): string {
    return (this.getRoomName(room)).charAt(0).toUpperCase();
  }

  getRoomAvatarUrl(room: Room): string | undefined {
    if (room.type === 'DM') return cleanAvatarUrl(this.getDmOtherMember(room)?.avatarUrl || room.avatarUrl);
    return cleanAvatarUrl(room.avatarUrl);
  }

  isRoomOnline(room: Room): boolean {
    if (room.type !== 'DM') return false;
    const other = this.getDmOtherMember(room);
    if (!other || other.status === 'INVISIBLE') return false;
    return other.online || other.status === 'ONLINE' || this.chatService.onlineUsers().has(String(other.userId));
  }

  getRoomBg(room: Room): string {
    if (room.type === 'GROUP') return 'linear-gradient(135deg, #0ea5e9, #14b8a6)';

    const palette = [
      'linear-gradient(135deg, #2563eb, #06b6d4)',
      'linear-gradient(135deg, #059669, #84cc16)',
      'linear-gradient(135deg, #dc2626, #f97316)',
      'linear-gradient(135deg, #7c3aed, #db2777)',
      'linear-gradient(135deg, #475569, #0f766e)',
    ];
    const seed = (room.roomId || room.name || '').split('')
      .reduce((sum, ch) => sum + (ch.codePointAt(0) || 0), 0);
    return palette[seed % palette.length];
  }

  getUnread(roomId: string): number {
    return this.unreadCounts[roomId] || 0;
  }

  private getDmOtherMember(room: Room): Member | null {
    const uid = this.user?.userId;
    const members = this.chatService.members()[room.roomId] || [];
    return members.find(m => String(m.userId) !== String(uid)) || null;
  }

  private memberDisplayName(member: Member): string {
    return member.fullName || member.username || `User ${member.userId}`;
  }

  private isCurrentUserLabel(name?: string): boolean {
    const normalized = (name || '').trim().toLowerCase();
    const current = this.user;
    if (!normalized || !current) return false;
    return [current.fullName, current.username]
      .filter(Boolean)
      .some(value => String(value).trim().toLowerCase() === normalized);
  }

  async deleteRoom(event: Event, roomId: string) {
    event.stopPropagation();
    if (!confirm('Are you sure you want to delete this chat? This action cannot be undone.')) return;
    
    try {
      await this.api.deleteRoom(roomId);
      this.toast.addToast('Chat deleted successfully', 'success');
      
      // If we deleted the active room, clear active room
      this.chatService.removeRoom(roomId);
      
      // Refresh room list
      await this.onRoomCreated(); 
    } catch (e: any) {
      this.toast.addToast(e?.message || 'Failed to delete chat', 'danger');
    }
  }

  onRoomCreated() {
    this.chatService.closeRoomCreation();
    const user = this.user;
    if (!user) return;
    this.api.getUserRooms(user.userId)
      .then(rooms => this.chatService.setRooms(
        rooms.sort((a: any, b: any) =>
          new Date(b.lastMessageAt || 0).getTime() - new Date(a.lastMessageAt || 0).getTime()
        )
      ));
  }

  goAdmin() {
    this.menuOpen.set(false);
    this.router.navigate(['/admin']);
  }

  goBilling() {
    this.menuOpen.set(false);
    this.router.navigate(['/billing']);
  }

  private createLocalNotificationId(): string {
    const bytes = new Uint32Array(2);
    globalThis.crypto?.getRandomValues(bytes);
    const suffix = Array.from(bytes, n => n.toString(36)).join('');
    return `local-${Date.now()}-${suffix}`;
  }
}
