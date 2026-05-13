import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../services/auth.service';

/**
 * OAuth2CallbackComponent
 * 
 * The backend (OAuth2AuthenticationSuccessHandler) redirects here with:
 *   /auth/oauth2/callback?token=<JWT>&refreshToken=<RT>&userId=<id>&username=<u>&email=<e>
 * 
 * Note: backend uses `token` (not `accessToken`) for the OAuth2 redirect.
 * Regular REST login uses `accessToken` in the JSON body.
 */
@Component({
  selector: 'app-oauth2-callback',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="auth-page">
      <div class="auth-card clay-lg" style="text-align:center; padding: 3rem;">
        @if (error) {
          <p style="font-size:2rem">❌</p>
          <p class="auth-error" style="margin: 1rem 0">{{ error }}</p>
          <a href="/login" class="btn-primary" style="display:inline-block; text-decoration:none">Back to Login</a>
        } @else {
          <p style="font-size:2rem">⏳</p>
          <p style="color: var(--text-muted); margin-top: 0.5rem">Signing you in…</p>
        }
      </div>
    </div>
  `,
  styleUrl: './auth-styles.css',
})
export class OAuth2CallbackComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private auth = inject(AuthService);

  error = '';

  ngOnInit() {
    const params = this.route.snapshot.queryParamMap;

    // OAuth2 success handler sends `token` (not `accessToken`)
    const token = params.get('token') || params.get('accessToken');
    const refreshToken = params.get('refreshToken') || '';
    const errorMsg = params.get('error');
    if (errorMsg) {
      this.error = decodeURIComponent(errorMsg);
      return;
    }

    if (!token) {
      this.error = 'OAuth2 login failed: no token received.';
      return;
    }

    // Reconstruct user object from individual query params
    // (backend sends them separately, not as a JSON blob)
    const userId = params.get('userId');
    const username = params.get('username') || '';
    const email = params.get('email') || '';

    if (!userId) {
      this.error = 'OAuth2 login failed: missing user data.';
      return;
    }

    const user = {
      userId: userId,
      username: username,
      email: email,
      fullName: params.get('fullName') || username,
      avatarUrl: params.get('avatarUrl') || undefined,
      role: params.get('role') || 'USER',
      subscriptionTier: params.get('subscriptionTier') || 'FREE',
    };

    this.auth.setAuth(token, refreshToken, user as any);

    setTimeout(() => {
      window.location.href = '/chat';
    }, 100);
  }
}
