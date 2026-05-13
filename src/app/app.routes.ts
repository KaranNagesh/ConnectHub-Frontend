import { Routes } from '@angular/router';
import { authGuard, publicGuard } from './guards/auth.guard';

export const routes: Routes = [
  { path: '', redirectTo: 'chat', pathMatch: 'full' },
  {
    path: 'login',
    canActivate: [publicGuard],
    loadComponent: () =>
      import('./components/auth/login.component').then(m => m.LoginComponent),
  },
  {
    path: 'register',
    canActivate: [publicGuard],
    loadComponent: () =>
      import('./components/auth/register.component').then(m => m.RegisterComponent),
  },
  {
    path: 'forgot-password',
    canActivate: [publicGuard],
    loadComponent: () =>
      import('./components/auth/forgot-password.component').then(m => m.ForgotPasswordComponent),
  },
  {
    path: 'verify-email',
    canActivate: [publicGuard],
    loadComponent: () =>
      import('./components/auth/verify-email.component').then(m => m.VerifyEmailComponent),
  },

  {
    path: 'auth/oauth2/callback',
    loadComponent: () =>
      import('./components/auth/oauth2-callback.component').then(m => m.OAuth2CallbackComponent),
  },
  {
    path: 'oauth2/callback',
    loadComponent: () =>
      import('./components/auth/oauth2-callback.component').then(m => m.OAuth2CallbackComponent),
  },
  {
    path: 'chat',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./components/layout/chat-layout.component').then(m => m.ChatLayoutComponent),
  },
  {
    path: 'billing',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./components/billing/billing-page.component').then(m => m.BillingPageComponent),
  },
  {
    path: 'admin',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./components/admin/admin-dashboard.component').then(m => m.AdminDashboardComponent),
  },
  { path: '**', redirectTo: 'chat' },
];
