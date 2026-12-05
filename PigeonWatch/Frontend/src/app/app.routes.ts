import { Routes } from '@angular/router';
import { adminGuard, authGuard, guestGuard, unknownRouteRedirect } from './core/auth/auth.guards';
import { devRoutes } from './dev/dev-routes';
import { messagesUrlMatcher } from './features/messages/messages-page/messages-url-matcher';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    canActivate: [authGuard],
    data: { layout: 'wide' },
    loadComponent: () =>
      import('./features/sightings/nearby-map-page/nearby-map-page').then((m) => m.NearbyMapPage),
  },
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login-page/login-page').then((m) => m.LoginPage),
  },
  {
    path: 'register',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/register-page/register-page').then((m) => m.RegisterPage),
  },
  {
    path: 'profile',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/profile/profile-page/profile-page').then((m) => m.ProfilePage),
  },
  {
    path: 'sightings/new',
    canActivate: [authGuard],
    data: { layout: 'wide' },
    loadComponent: () =>
      import('./features/sightings/report-sighting-page/report-sighting-page').then(
        (m) => m.ReportSightingPage,
      ),
  },
  {
    path: 'sightings/list',
    canActivate: [authGuard],
    data: { layout: 'wide' },
    loadComponent: () =>
      import('./features/sightings/sighting-list-page/sighting-list-page').then(
        (m) => m.SightingListPage,
      ),
  },
  {
    path: 'sightings/:id/edit',
    canActivate: [authGuard],
    data: { layout: 'wide' },
    loadComponent: () =>
      import('./features/sightings/edit-sighting-page/edit-sighting-page').then(
        (m) => m.EditSightingPage,
      ),
  },
  {
    path: 'sightings/:id',
    canActivate: [authGuard],
    data: { layout: 'wide' },
    loadComponent: () =>
      import('./features/sightings/sighting-detail-page/sighting-detail-page').then(
        (m) => m.SightingDetailPage,
      ),
  },
  {
    matcher: messagesUrlMatcher,
    canActivate: [authGuard],
    data: { layout: 'wide', fill: true },
    loadComponent: () =>
      import('./features/messages/messages-page/messages-page').then((m) => m.MessagesPage),
  },
  {
    path: 'admin/users',
    canActivate: [authGuard, adminGuard],
    data: { layout: 'wide' },
    loadComponent: () =>
      import('./features/admin/admin-users-page/admin-users-page').then((m) => m.AdminUsersPage),
  },
  {
    path: 'admin/users/:id',
    canActivate: [authGuard, adminGuard],
    data: { layout: 'wide', fill: 'xl' },
    loadComponent: () =>
      import('./features/admin/admin-user-page/admin-user-page').then((m) => m.AdminUserPage),
  },
  ...devRoutes,
  {
    path: '**',
    redirectTo: unknownRouteRedirect,
  },
];
