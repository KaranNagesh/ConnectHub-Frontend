import { Component, OnInit, signal, inject, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { format } from 'date-fns';
import { cleanAvatarUrl } from '../../core/avatar-url';

type Tab = 'users' | 'audit' | 'broadcast';
type SortField = 'name' | 'username' | 'role' | 'status' | 'joined';

@Component({
  selector: 'app-admin-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './admin-dashboard.component.html',
  styleUrl: './admin-dashboard.css',
})
export class AdminDashboardComponent implements OnInit {
  private router = inject(Router);
  private api = inject(ApiService);
  private auth = inject(AuthService);

  tab = signal<Tab>('users');
  users = signal<any[]>([]);
  auditLogs = signal<any[]>([]);
  analytics = signal<any>({});
  loading = signal(false);
  error = signal('');
  searchQuery = '';
  broadcastTitle = 'ConnectHub update';
  broadcastMessage = '';
  broadcastSending = signal(false);
  confirmAction = signal<{ type: string; userId: string; name: string } | null>(null);
  usersPage = signal(0);
  auditPage = signal(0);
  sortField = signal<SortField>('joined');
  sortDir = signal<'asc' | 'desc'>('desc');

  readonly PAGE_SIZE = 20;

  get currentUser() { return this.auth.user(); }

  get stats() {
    const all = this.users();
    const a = this.analytics();
    const localSuspended = all.filter(u => this.isSuspendedUser(u)).length;
    const localActive = all.filter(u => this.isActiveUser(u)).length;
    return {
      total: a.totalUsers ?? all.length,
      active: a.activeUsers ?? localActive,
      suspended: Math.max(Number(a.suspendedUsers ?? 0), localSuspended),
      admins: a.adminUsers ?? all.filter(u => u.role === 'ADMIN' || u.role === 'PLATFORM_ADMIN').length,
      totalMessages: a.totalMessages ?? 0,
      messagesLast24h: a.messagesLast24h ?? 0,
      totalRooms: a.totalRooms ?? 0,
      activeConnections: a.activeConnections ?? 0,
      storageUsedMb: a.storageUsedMb ?? 0,
    };
  }

  get filteredUsers() {
    const q = this.searchQuery.toLowerCase();
    let users = q
      ? this.users().filter(u =>
          (u.fullName || '').toLowerCase().includes(q) ||
          (u.username || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q))
      : [...this.users()];

    const field = this.sortField();
    const dir = this.sortDir() === 'asc' ? 1 : -1;
    users.sort((a, b) => {
      let av = field === 'joined' ? new Date(a.createdAt).getTime()
        : field === 'name' ? (a.fullName || '')
        : field === 'username' ? (a.username || '')
        : field === 'role' ? (a.role || '')
        : (a.status || '');
      let bv = field === 'joined' ? new Date(b.createdAt).getTime()
        : field === 'name' ? (b.fullName || '')
        : field === 'username' ? (b.username || '')
        : field === 'role' ? (b.role || '')
        : (b.status || '');
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return 0;
    });
    return users;
  }

  get pagedUsers() {
    const start = this.usersPage() * this.PAGE_SIZE;
    return this.filteredUsers.slice(start, start + this.PAGE_SIZE);
  }

  get totalPages() {
    return Math.ceil(this.filteredUsers.length / this.PAGE_SIZE);
  }

  ngOnInit() {
    this.loadUsers();
    this.loadAuditLogs();
    this.loadPlatformAnalytics();
  }

  async refreshAll() {
    await Promise.all([this.loadUsers(), this.loadAuditLogs(), this.loadPlatformAnalytics()]);
  }

  async loadUsers() {
    this.loading.set(true); this.error.set('');
    try {
      const data = await this.api.adminGetUsers();
      const users = Array.isArray(data) ? data : data?.users || data?.content || [];
      this.users.set(users.map((u: any) => this.normalizeAdminUser(u)));
    } catch (e: any) {
      this.error.set(e.message || 'Failed to load users');
    } finally { this.loading.set(false); }
  }

  async loadAuditLogs() {
    try {
      const data = await this.api.adminGetAudit(this.auditPage(), 20).catch(() => null);
      if (data) this.auditLogs.set(Array.isArray(data) ? data : data?.logs || data?.content || []);
    } catch {}
  }

  async loadPlatformAnalytics() {
    const results = await Promise.allSettled([
      this.api.adminGetAuthAnalytics(),
      this.api.adminGetMessageAnalytics(),
      this.api.adminGetRoomAnalytics(),
      this.api.adminGetMediaAnalytics(),
      this.api.adminGetWsConnections(),
    ]);

    const merged = results.reduce((acc: any, result) => {
      if (result.status === 'fulfilled' && result.value) return { ...acc, ...result.value };
      return acc;
    }, {});
    this.analytics.set(merged);
  }

  setSort(field: SortField) {
    if (this.sortField() === field) this.sortDir.update(d => d === 'asc' ? 'desc' : 'asc');
    else { this.sortField.set(field); this.sortDir.set('asc'); }
  }

  isCurrentUser(userId: string) { return this.currentUser?.userId === userId; }
  isAdmin(user: any) { return user.role === 'ADMIN' || user.role === 'PLATFORM_ADMIN'; }

  confirmDo(type: string, userId: string, name: string) {
    this.confirmAction.set({ type, userId, name });
  }

  cancelConfirm() { this.confirmAction.set(null); }

  async executeAction() {
    const a = this.confirmAction();
    if (!a) return;
    this.loading.set(true);
    try {
      if (a.type === 'suspend') await this.api.adminSuspendUser(a.userId);
      else if (a.type === 'reactivate') await this.api.adminReactivateUser(a.userId);
      else if (a.type === 'delete') await this.api.adminDeleteUser(a.userId);
      await Promise.all([this.loadUsers(), this.loadPlatformAnalytics()]);
    } catch (e: any) {
      this.error.set(e.message || 'Action failed');
    } finally {
      this.loading.set(false);
      this.confirmAction.set(null);
    }
  }

  async sendBroadcast() {
    const message = this.broadcastMessage.trim();
    if (!message) {
      this.error.set('Broadcast message is required');
      return;
    }
    this.broadcastSending.set(true);
    this.error.set('');
    try {
      await this.api.adminSendBroadcast(this.broadcastTitle.trim() || 'ConnectHub update', message);
      this.broadcastMessage = '';
      await this.loadPlatformAnalytics();
    } catch (e: any) {
      this.error.set(e.message || 'Broadcast failed');
    } finally {
      this.broadcastSending.set(false);
    }
  }

  formatDate(d: string) {
    try { return format(new Date(d), 'MMM d, yyyy'); } catch { return d || '—'; }
  }

  getAuditIcon(action: string) {
    const a = (action || '').toUpperCase();
    if (a.includes('SUSPEND')) return 'S';
    if (a.includes('REACTIVATE') || a.includes('ACTIVATE')) return 'A';
    if (a.includes('DELETE')) return 'D';
    return 'L';
  }

  getStatusClass(status: string) {
    const s = (status || '').toUpperCase();
    if (s === 'ACTIVE' || s === 'ONLINE' || s === 'AWAY' || s === 'DND' || s === 'INVISIBLE') return 'active';
    if (s === 'SUSPENDED') return 'suspended';
    if (s === 'DELETED') return 'deleted';
    return '';
  }

  private normalizeAdminUser(user: any) {
    const active = user.active ?? user.isActive;
    const rawStatus = String(user.status || '').toUpperCase();
    const status = active === false ? 'SUSPENDED' : (rawStatus || 'ACTIVE');
    return {
      ...user,
      userId: user.userId != null ? String(user.userId) : user.userId,
      avatarUrl: cleanAvatarUrl(user.avatarUrl),
      active,
      status,
    };
  }

  private isSuspendedUser(user: any) {
    return user?.active === false || String(user?.status || '').toUpperCase() === 'SUSPENDED';
  }

  private isActiveUser(user: any) {
    const status = String(user?.status || '').toUpperCase();
    return user?.active !== false && status !== 'SUSPENDED' && status !== 'DELETED';
  }

  goBack() { this.router.navigate(['/chat']); }
}
