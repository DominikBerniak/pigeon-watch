import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  Router,
  RouterStateSnapshot,
  UrlTree,
  convertToParamMap,
  provideRouter,
} from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, firstValueFrom, isObservable, of } from 'rxjs';
import { routes } from '../../app.routes';
import { NearbyMapPage } from '../../features/sightings/nearby-map-page/nearby-map-page';
import { MapView } from '../../shared/map/map-view/map-view';
import { MapViewStub } from '../../shared/map/testing/map-view-stub';
import { adminGuard, authGuard, guestGuard } from './auth.guards';
import { SessionService } from './session.service';

describe('auth guards', () => {
  const authenticated = signal(false);
  const admin = signal(false);
  let ready: () => Observable<void>;

  beforeEach(() => {
    authenticated.set(false);
    admin.set(false);
    ready = () => of(undefined);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(routes),
        {
          provide: SessionService,
          useValue: {
            whenReady: () => ready(),
            isAuthenticated: authenticated.asReadonly(),
            isAdmin: admin.asReadonly(),
          },
        },
      ],
    });
    TestBed.overrideComponent(NearbyMapPage, {
      remove: { imports: [MapView] },
      add: { imports: [MapViewStub] },
    });
  });

  function serialize(result: unknown): string {
    expect(result).toBeInstanceOf(UrlTree);

    return TestBed.inject(Router).serializeUrl(result as UrlTree);
  }

  function runGuard(guard: () => unknown): Promise<unknown> {
    const result = TestBed.runInInjectionContext(guard);
    expect(isObservable(result)).toBe(true);

    return firstValueFrom(result as Observable<unknown>);
  }

  function guestRoute(returnUrl: string | null): ActivatedRouteSnapshot {
    const params = returnUrl === null ? {} : { returnUrl };

    return { queryParamMap: convertToParamMap(params) } as ActivatedRouteSnapshot;
  }

  it('sends a logged-out visit to a protected page to login with a return URL', async () => {
    const result = await runGuard(() =>
      authGuard({} as ActivatedRouteSnapshot, { url: '/sightings/1' } as RouterStateSnapshot),
    );

    expect(serialize(result)).toBe('/login?returnUrl=%2Fsightings%2F1');
  });

  it('lets an authenticated user through', async () => {
    authenticated.set(true);

    const result = await runGuard(() =>
      authGuard({} as ActivatedRouteSnapshot, { url: '/' } as RouterStateSnapshot),
    );

    expect(result).toBe(true);
  });

  it('routes a logged-out deep link to login with the full return URL', async () => {
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/sightings/1');

    expect(TestBed.inject(Router).url).toBe('/login?returnUrl=%2Fsightings%2F1');
  });

  it('keeps the query string of an unknown deep link in the return URL', async () => {
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/anything?x=1');

    expect(TestBed.inject(Router).url).toBe('/login?returnUrl=%2Fanything%3Fx%3D1');
  });

  it('sends an authenticated user from an unknown URL to the home page', async () => {
    authenticated.set(true);
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/anything');

    expect(TestBed.inject(Router).url).toBe('/');
    expect(harness.routeNativeElement?.querySelector('app-map-view')).not.toBeNull();
    expect(harness.routeNativeElement?.querySelector('.leaflet-container')).toBeNull();
  });

  it('routes a logged-out visit to the home page to login', async () => {
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/');

    expect(TestBed.inject(Router).url).toBe('/login?returnUrl=%2F');
  });

  it('lets a guest open login', async () => {
    const result = await runGuard(() => guestGuard(guestRoute('/a'), {} as RouterStateSnapshot));

    expect(result).toBe(true);
  });

  it('sends an authenticated user from login to a safe return URL', async () => {
    authenticated.set(true);

    const result = await runGuard(() =>
      guestGuard(guestRoute('/a?b=1'), {} as RouterStateSnapshot),
    );

    expect(serialize(result)).toBe('/a?b=1');
  });

  it.each(['//evil.com', 'https://evil.com', null])(
    'sends an authenticated user to / for return URL %s',
    async (returnUrl) => {
      authenticated.set(true);

      const result = await runGuard(() =>
        guestGuard(guestRoute(returnUrl), {} as RouterStateSnapshot),
      );

      expect(serialize(result)).toBe('/');
    },
  );

  it('lets an admin through the admin guard', async () => {
    authenticated.set(true);
    admin.set(true);

    const result = await runGuard(() =>
      adminGuard({} as ActivatedRouteSnapshot, { url: '/admin/users' } as RouterStateSnapshot),
    );

    expect(result).toBe(true);
  });

  it('sends a member from the admin guard to the home page', async () => {
    authenticated.set(true);

    const result = await runGuard(() =>
      adminGuard({} as ActivatedRouteSnapshot, { url: '/admin/users' } as RouterStateSnapshot),
    );

    expect(serialize(result)).toBe('/');
  });

  it('waits for the session to be ready before the admin guard decides', () => {
    const readiness = new Subject<void>();
    let decided: unknown = undefined;

    ready = () => readiness.asObservable();
    authenticated.set(true);
    const result = TestBed.runInInjectionContext(() =>
      adminGuard({} as ActivatedRouteSnapshot, { url: '/admin/users' } as RouterStateSnapshot),
    ) as Observable<unknown>;

    result.subscribe((value) => (decided = value));
    admin.set(true);

    expect(decided).toBeUndefined();

    readiness.next();
    readiness.complete();

    expect(decided).toBe(true);
  });

  it('lands a member who types an admin URL on the home page', async () => {
    authenticated.set(true);
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/admin/users');

    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('routes a logged-out visit to an admin page to login', async () => {
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/admin/users/user-1');

    expect(TestBed.inject(Router).url).toBe('/login?returnUrl=%2Fadmin%2Fusers%2Fuser-1');
  });
});
