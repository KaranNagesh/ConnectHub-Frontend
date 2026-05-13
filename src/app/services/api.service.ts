import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { ToastService } from './toast.service';
import { AuthService, User } from './auth.service';
import { environment } from '../../environments/environment';

const API = environment.apiGatewayUrl + '/api/v1';

function getServiceName(path: string): string {
  if (path.startsWith('/auth')) return 'Authentication Service';
  if (path.startsWith('/rooms')) return 'Room Service';
  if (path.startsWith('/messages')) return 'Message Service';
  if (path.startsWith('/users')) return 'User Administration';
  if (path.startsWith('/billing') || path.startsWith('/payments')) return 'Payment Service';
  if (path.startsWith('/presence')) return 'Presence Service';
  if (path.startsWith('/media')) return 'Media Provider';
  if (path.startsWith('/notifications')) return 'Notification Service';
  return 'Backend Service';
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private toast = inject(ToastService);
  private router = inject(Router);
  private auth = inject(AuthService);

  async req<T = any>(method: string, path: string, body?: any, auth = true): Promise<T> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = localStorage.getItem('accessToken');
    if (auth && token) headers['Authorization'] = 'Bearer ' + token;

    const config: RequestInit = { method, headers };
    if (body) config.body = JSON.stringify(body);

    let res: Response;
    try {
      res = await fetch(API + path, config);
    } catch (err) {
      this.toast.addToast('API Gateway or Network is unreachable.', 'danger');
      throw err;
    }

    if (res.status === 401 && auth) {
      const ok = await this.tryRefresh();
      if (ok) return this.req<T>(method, path, body, auth);
      this.toast.addToast('Your session has expired. Please log in again.', 'warning');
      localStorage.clear();
      this.router.navigate(['/login']);
      throw new Error('Session expired');
    }

    if (res.status === 204) return null as T;

    const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
    if (!res.ok) {
      if (res.status === 404 && path.includes('/auth/profile/')) {
        this.toast.addToast('User session data is stale. Please log in again.', 'warning');
        localStorage.clear();
        this.router.navigate(['/login']);
        throw new Error('Profile not found');
      }
      if ([502, 503, 504].includes(res.status)) {
        const msg = `${getServiceName(path)} is currently unavailable. Please try again later.`;
        this.toast.addToast(msg, 'danger');
        throw new Error(msg);
      }
      const msg = data?.message || data?.error || (Array.isArray(data?.errors) ? data.errors.join(', ') : null) || 'Request failed';
      this.toast.addToast(msg, 'danger');
      throw new Error(msg);
    }
    return data;
  }

  async tryRefresh(): Promise<boolean> {
    const rt = localStorage.getItem('refreshToken');
    if (!rt) return false;
    try {
      const res = await fetch(API + '/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: rt }),
      });
      if (!res.ok) return false;
      const data = await res.json();
      // AuthResponse uses `accessToken`; normalize userId too
      const token = data.accessToken || data.token;
      if (!token) return false;
      const refreshToken = data.refreshToken || rt;
      const currentUser = this.auth.user() || JSON.parse(localStorage.getItem('user') || 'null');
      localStorage.setItem('accessToken', token);
      localStorage.setItem('refreshToken', refreshToken);
      if (data.user) {
        const u = { ...data.user, userId: data.user.userId != null ? String(data.user.userId) : data.user.userId };
        this.auth.setAuth(token, refreshToken, u as User);
      } else if (currentUser) {
        this.auth.setAuth(token, refreshToken, currentUser as User);
      }
      return true;
    } catch {
      return false;
    }
  }

  // Auth
  register(d: any) { return this.req('POST', '/auth/register', d, false); }
  login(d: any) { return this.req('POST', '/auth/login', d, false); }
  loginAsGuest() { return this.req('POST', '/auth/guest', null, false); }

  requestEmailLoginOtp(email: string) { return this.req('POST', '/auth/login/email/request-otp', { email }, false); }
  loginWithEmailOtp(email: string, otp: string) { return this.req('POST', '/auth/login/email/verify-otp', { email, otp }, false); }
  requestPhoneLoginOtp(phoneNumber: string) { return this.req('POST', '/auth/login/phone/request-otp', { phoneNumber }, false); }
  loginWithPhoneOtp(phoneNumber: string, otp: string) { return this.req('POST', '/auth/login/phone/verify-otp', { phoneNumber, otp }, false); }

  resendOtp(email: string) { return this.req('POST', '/auth/resend-registration-otp', { email }, false); }
  verifyOtp(d: any) { return this.req('POST', '/auth/verify-registration-otp', d, false); }


  logout() { return this.req('POST', '/auth/logout'); }
  forgotPassword(email: string) { return this.req('POST', '/auth/forgot-password', { email }, false); }
  verifyResetOtp(d: any) { return this.req('POST', '/auth/verify-reset-otp', d, false); }
  resetPassword(d: any) { return this.req('POST', '/auth/reset-password', d, false); }
  getProfile(id: string) { return this.req('GET', '/auth/profile/' + id); }
  getPublicProfile(id: number) { return this.req('GET', '/auth/profile/' + id); }
  updateProfile(id: string, d: any) { return this.req('PUT', '/auth/profile/' + id, d); }
  async uploadProfileAvatar(userId: string, file: File): Promise<any> {
    const fd = new FormData();
    fd.append('file', file);
    const doUpload = () => {
      const token = localStorage.getItem('accessToken');
      return fetch(API + '/auth/profile/' + userId + '/avatar', {
        method: 'POST',
        headers: token ? { Authorization: 'Bearer ' + token } : {},
        body: fd,
      });
    };

    let res: Response;
    try {
      res = await doUpload();
    } catch (err) {
      this.toast.addToast('Authentication Service or network is unreachable.', 'danger');
      throw err;
    }

    if (res.status === 401) {
      const ok = await this.tryRefresh();
      if (ok) res = await doUpload();
      else {
        this.toast.addToast('Your session has expired. Please log in again.', 'warning');
        localStorage.clear();
        this.auth.clearAuth();
        this.router.navigate(['/login']);
        throw new Error('Session expired');
      }
    }

    const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
    if (!res.ok) {
      const msg = data?.message || data?.error || `Avatar upload failed: ${res.status}`;
      this.toast.addToast(msg, 'danger');
      throw new Error(msg);
    }
    return data;
  }
  changePassword(id: string, d: any) { return this.req('PUT', '/auth/password/' + id, d); }
  searchUsers(q: string) { return this.req('GET', '/auth/search?q=' + encodeURIComponent(q)); }
  updateStatus(id: string, status: string) { return this.req('PUT', '/auth/status/' + id, { status }); }
  checkUsername(username: string) { return this.req('GET', '/auth/search?q=' + encodeURIComponent(username)); }
  getUsersByIds(ids: string[]) { return this.req('POST', '/auth/users/batch', ids.map(id => Number(id))); }

  // Rooms
  createRoom(d: any) { return this.req('POST', '/rooms', d); }
  getUserRooms(uid: string) { return this.req('GET', '/rooms/user/' + uid); }
  getRoom(id: string) { return this.req('GET', '/rooms/' + id); }
  getRoomMembers(id: string) { return this.req('GET', '/rooms/' + id + '/members'); }
  addMember(rid: string, uid: string, role = 'MEMBER') {
    return this.req('POST', '/rooms/' + rid + '/members/' + uid + '?role=' + encodeURIComponent(role));
  }
  removeMember(rid: string, uid: string) { return this.req('DELETE', '/rooms/' + rid + '/members/' + uid); }
  updateRoom(id: string, d: any) { return this.req('PUT', '/rooms/' + id, d); }
  async uploadRoomAvatar(roomId: string, file: File): Promise<any> {
    const fd = new FormData();
    fd.append('file', file);
    const doUpload = () => {
      const token = localStorage.getItem('accessToken');
      return fetch(API + '/rooms/' + roomId + '/avatar', {
        method: 'POST',
        headers: token ? { Authorization: 'Bearer ' + token } : {},
        body: fd,
      });
    };

    let res: Response;
    try {
      res = await doUpload();
    } catch (err) {
      this.toast.addToast('Room Service or network is unreachable.', 'danger');
      throw err;
    }

    if (res.status === 401) {
      const ok = await this.tryRefresh();
      if (ok) res = await doUpload();
      else {
        this.toast.addToast('Your session has expired. Please log in again.', 'warning');
        localStorage.clear();
        this.auth.clearAuth();
        this.router.navigate(['/login']);
        throw new Error('Session expired');
      }
    }

    const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
    if (!res.ok) {
      const msg = data?.message || data?.error || `Group photo upload failed: ${res.status}`;
      this.toast.addToast(msg, 'danger');
      throw new Error(msg);
    }
    return data;
  }
  deleteRoom(id: string) { return this.req('DELETE', '/rooms/' + id); }
  updateMemberRole(rid: string, uid: string, role: string) { return this.req('PUT', '/rooms/' + rid + '/members/' + uid + '/role', { role }); }
  muteMember(rid: string, uid: string, m: boolean) { return this.req('PUT', '/rooms/' + rid + '/members/' + uid + '/mute?muted=' + m); }
  pinMessage(rid: string, mid: string) { return this.req('PUT', '/rooms/' + rid + '/pin/' + mid); }
  unpinMessage(rid: string) { return this.req('DELETE', '/rooms/' + rid + '/pin'); }
  markRoomRead(rid: string, uid: string) { return this.req('PUT', '/rooms/' + rid + '/read/' + uid); }
  checkMembership(rid: string, uid: string) { return this.req('GET', '/rooms/' + rid + '/members/' + uid + '/check'); }
  getAllRooms() { return this.req('GET', '/rooms'); }

  // Messages
  getMessages(roomId: string, before?: string, limit = 50) {
    let u = '/messages/room/' + roomId + '?limit=' + limit;
    if (before) u += '&before=' + encodeURIComponent(before);
    return this.req('GET', u);
  }
  editMessage(id: string, content: string) { return this.req('PUT', '/messages/' + id, { content }); }
  deleteMessage(id: string) { return this.req('DELETE', '/messages/' + id); }
  searchMessages(rid: string, kw: string) { return this.req('GET', '/messages/room/' + rid + '/search?keyword=' + encodeURIComponent(kw)); }
  addReaction(mid: string, emoji: string) { return this.req('POST', '/messages/' + mid + '/reactions', { emoji }); }
  removeReaction(mid: string, emoji: string) { return this.req('DELETE', '/messages/' + mid + '/reactions?emoji=' + encodeURIComponent(emoji)); }
  getReactions(mid: string) { return this.req('GET', '/messages/' + mid + '/reactions'); }
  clearHistory(rid: string) { return this.req('DELETE', '/messages/room/' + rid + '/clear'); }

  async uploadFile(file: File, roomId: string): Promise<any> {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('roomId', roomId);
    const doUpload = () => {
      const token = localStorage.getItem('accessToken');
      return fetch(API + '/media/upload', {
        method: 'POST',
        headers: token ? { Authorization: 'Bearer ' + token } : {},
        body: fd,
      });
    };

    let res: Response;
    try {
      res = await doUpload();
    } catch (err) {
      this.toast.addToast('Media Provider or network is unreachable.', 'danger');
      throw err;
    }

    if (res.status === 401) {
      const ok = await this.tryRefresh();
      if (ok) res = await doUpload();
      else {
        this.toast.addToast('Your session has expired. Please log in again.', 'warning');
        localStorage.clear();
        this.auth.clearAuth();
        this.router.navigate(['/login']);
        throw new Error('Session expired');
      }
    }

    const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
    if (!res.ok) {
      if ([502, 503, 504].includes(res.status)) {
        const msg = 'Media Provider is currently unavailable. Please try again later.';
        this.toast.addToast(msg, 'danger');
        throw new Error(msg);
      }
      const msg = data?.message || data?.error || `Upload failed: ${res.status}`;
      this.toast.addToast(msg, res.status === 429 ? 'warning' : 'danger');
      throw new Error(msg);
    }
    return data;
  }
  getRoomMedia(rid: string) { return this.req('GET', '/media/room/' + rid); }
  getMediaDownloadUrl(mediaId: string) { return this.req('GET', '/media/' + mediaId + '/download-url'); }

  // Notifications
  getNotifications(uid: string) { return this.req('GET', '/notifications/user/' + uid); }
  markNotifRead(id: string) { return this.req('PUT', '/notifications/' + id + '/read'); }
  markAllNotifsRead(uid: string) { return this.req('PUT', '/notifications/user/' + uid + '/read-all'); }
  getUnreadCount(uid: string) { return this.req('GET', '/notifications/user/' + uid + '/unread-count'); }
  getWsUnreadCounts(uid: string) { return this.req('GET', '/ws/unread/' + uid); }
  getPlatformBroadcasts(limit = 20, since?: string) {
    let url = '/ws/broadcasts/recent?limit=' + encodeURIComponent(String(limit));
    if (since) url += '&since=' + encodeURIComponent(since);
    return this.req('GET', url);
  }
  registerDeviceToken(token: string, platform = 'WEB') { return this.req('POST', '/notifications/devices', { token, platform }); }
  unregisterDeviceToken(token: string) { return this.req('DELETE', '/notifications/devices', { token }); }

  // Presence
  ping(uid: string) { return this.req('POST', '/presence/ping/' + uid); }
  setOnline(uid: string) { return this.req('POST', '/presence/online/' + uid, { deviceType: 'WEB', sessionId: 'browser' }); }
  setOffline(uid: string) { return this.req('POST', '/presence/offline/' + uid); }
  getPresence(uid: string) { return this.req('GET', '/presence/' + uid); }
  getBulkPresence(ids: string[]) { return this.req('POST', '/presence/bulk', ids.map(id => Number(id))); }

  // Admin
  adminGetUsers() { return this.req('GET', '/auth/admin/users'); }
  adminSuspendUser(id: string) { return this.req('PUT', '/auth/admin/users/' + id + '/suspend'); }
  adminReactivateUser(id: string) { return this.req('PUT', '/auth/admin/users/' + id + '/reactivate'); }
  adminDeleteUser(id: string) { return this.req('DELETE', '/auth/admin/users/' + id); }
  adminGetAudit(page = 0, size = 50) { return this.req('GET', `/auth/admin/audit?page=${page}&size=${size}`); }
  adminGetStats() { return this.adminGetUsers(); }
  adminGetRooms(page = 0, size = 20) { return this.req('GET', `/rooms?page=${page}&size=${size}`); }
  adminDeleteRoom(id: string) { return this.req('DELETE', '/rooms/' + id); }
  adminGetAuthAnalytics() { return this.req('GET', '/auth/admin/analytics'); }
  adminGetMessageAnalytics() { return this.req('GET', '/messages/admin/analytics'); }
  adminGetRoomAnalytics() { return this.req('GET', '/rooms/admin/analytics'); }
  adminGetMediaAnalytics() { return this.req('GET', '/media/admin/analytics'); }
  adminGetWsConnections() { return this.req('GET', '/ws/admin/connections'); }
  adminSendBroadcast(title: string, message: string) {
    return this.req('POST', '/ws/admin/broadcast', { title, message });
  }

  // Payment routes: /api/v1/payments/subscription/*
  // Gateway injects X-User-Id from JWT; no uid path params needed.
  getPaymentCheckoutConfig() { return this.req('GET', '/payments/subscription/checkout-config'); }
  getSubscriptionStatus() { return this.req('GET', '/payments/subscription/status'); }
  createSubscription(planId: string, totalCount = 12) {
    return this.req('POST', '/payments/subscription/create', { planId, totalCount });
  }
  confirmSubscriptionPayment(data: {
    razorpayPaymentId: string;
    razorpaySubscriptionId: string;
    razorpaySignature: string;
  }) {
    return this.req('POST', '/payments/subscription/confirm', data);
  }
  getPaymentHistory() { return this.req('GET', '/payments/subscription/payments'); }
  cancelSubscription(razorpaySubId: string) {
    return this.req('POST', '/payments/subscription/cancel', { razorpaySubId });
  }
  getPlans() { return this.req('GET', '/payments/subscription/plans'); }
  getSubscription(_uid: string) { return this.getSubscriptionStatus(); }
  createCheckout(_uid: string, planId: string) { return this.createSubscription(planId); }
  getPaymentHistoryByUser(_uid: string) { return this.getPaymentHistory(); }
}
