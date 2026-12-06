import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, Component, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, Routes, provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { SessionService } from './core/auth/session.service';
import { ConfigurationService, CurrentUser } from './core/configuration/configuration.service';
import { devRoutes } from './dev/dev-routes';
import { environment } from '../environments/environment';

@Component({ template: '' })
class BlankPage {}

const testRoutes: Routes = [
  { path: '', pathMatch: 'full', component: BlankPage, data: { layout: 'wide' } },
  { path: 'roomy', component: BlankPage, data: { layout: 'roomy' } },
  { path: 'profile', component: BlankPage },
  { path: 'fill', component: BlankPage, data: { fill: true } },
  { path: 'fill-xl', component: BlankPage, data: { fill: 'xl' } },
];

describe('App', () => {
  const currentUser = signal<CurrentUser | null>(null);
  const logout = vi.fn();

  beforeEach(async () => {
    currentUser.set(null);
    logout.mockReset();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(testRoutes),
        {
          provide: SessionService,
          useValue: {
            currentUser: currentUser.asReadonly(),
            isAdmin: computed(() => currentUser()?.roles.includes('Admin') ?? false),
            logout,
          },
        },
      ],
    }).compileComponents();
  });

  async function render(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    return fixture.nativeElement;
  }

  it('renders the warm-up panel above the router outlet', async () => {
    const element = await render();
    const panel = element.querySelector('app-warmup-panel');
    const outlet = element.querySelector('main router-outlet');

    expect(panel).not.toBeNull();
    expect(outlet).not.toBeNull();
    expect(panel?.compareDocumentPosition(outlet as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('hides the header when nobody is logged in', async () => {
    const element = await render();

    expect(element.querySelector('header')).toBeNull();
  });

  async function openUserMenu(): Promise<HTMLElement> {
    currentUser.set({ id: '1', email: 'jan@example.com', displayName: 'Jan K', roles: [] });
    const element = await render();
    const trigger = element.querySelector<HTMLButtonElement>('header button.app-header__account');

    trigger?.click();
    await TestBed.inject(ApplicationRef).whenStable();

    return element;
  }

  function menuItems(): HTMLElement[] {
    return Array.from(document.body.querySelectorAll<HTMLElement>('[role="menuitem"]'));
  }

  it('shows a user icon button named after the user without the email', async () => {
    currentUser.set({ id: '1', email: 'jan@example.com', displayName: 'Jan K', roles: [] });
    const element = await render();
    const header = element.querySelector('header');
    const trigger = header?.querySelector<HTMLButtonElement>('button.app-header__account');

    expect(header?.querySelectorAll('button').length).toBe(1);
    expect(trigger?.getAttribute('aria-label')).toBe('Account menu for Jan K');
    expect(trigger?.getAttribute('aria-haspopup')).toBe('menu');

    trigger?.dispatchEvent(new MouseEvent('mouseenter'));

    expect(document.body.querySelector('.pw-tooltip')?.textContent).toBe('Profile');

    trigger?.dispatchEvent(new MouseEvent('mouseleave'));
    expect(trigger?.textContent?.trim()).toBe('');
    expect(trigger?.querySelector('app-icon[name="user"] svg')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
    expect(header?.textContent).not.toContain('Jan K');
    expect(header?.textContent).not.toContain('jan@example.com');
    expect(document.body.querySelector('.app-header__menu-name')).toBeNull();
    expect(menuItems()).toEqual([]);
  });

  it('opens a menu headed by the user name, then Profile, Language and Log out', async () => {
    await openUserMenu();

    const menu = document.body.querySelector<HTMLElement>('[role="menu"]');
    const name = menu?.querySelector<HTMLElement>('.app-header__menu-name');
    const items = menuItems();

    expect(name?.textContent?.trim()).toBe('Jan K');
    expect(name?.getAttribute('role')).toBeNull();
    expect(name?.hasAttribute('tabindex')).toBe(false);
    expect(name?.compareDocumentPosition(items[0])).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(menu?.textContent).not.toContain('jan@example.com');
    expect(items.map((item) => item.textContent?.trim())).toEqual([
      'Profile',
      'Language',
      'Log out',
    ]);
    expect(items[0].getAttribute('href')).toBe('/profile');
  });

  it('adds Moderation between Profile and Language for an admin', async () => {
    currentUser.set({ id: '1', email: 'jan@example.com', displayName: 'Jan K', roles: ['Admin'] });
    const element = await render();

    element.querySelector<HTMLButtonElement>('header button.app-header__account')?.click();
    await TestBed.inject(ApplicationRef).whenStable();

    const items = menuItems();

    expect(items.map((item) => item.textContent?.trim())).toEqual([
      'Profile',
      'Moderation',
      'Language',
      'Log out',
    ]);
    expect(items[1].getAttribute('href')).toBe('/admin/users');
  });

  it('puts the report, messages and account icon buttons in that order', async () => {
    currentUser.set({ id: '1', email: 'jan@example.com', displayName: 'Jan K', roles: [] });
    const element = await render();
    const user = element.querySelector('header .app-header__user');
    const controls = Array.from(user?.querySelectorAll<HTMLElement>('a, button') ?? []);

    expect(controls.length).toBe(3);
    expect(controls[0].classList).toContain('app-header__report');
    expect(controls[1].classList).toContain('app-header__messages');
    expect(controls[2].classList).toContain('app-header__account');
    expect(
      controls.map((control) => control.querySelector('app-icon')?.getAttribute('name')),
    ).toEqual(['report', 'mail', 'user']);
  });

  it('links the plus icon button to the report sighting page', async () => {
    currentUser.set({ id: '1', email: 'jan@example.com', displayName: 'Jan K', roles: [] });
    const element = await render();
    const link = element.querySelector<HTMLAnchorElement>('header a.app-header__report');

    expect(link?.getAttribute('href')).toBe('/sightings/new');
    expect(link?.getAttribute('aria-label')).toBe('Report sighting');
    expect(link?.textContent?.trim()).toBe('');
    expect(link?.querySelector('app-icon[name="report"] svg')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
  });

  it('links the email icon button to the messages page', async () => {
    currentUser.set({ id: '1', email: 'jan@example.com', displayName: 'Jan K', roles: [] });
    const element = await render();
    const link = element.querySelector<HTMLAnchorElement>('header a.app-header__messages');

    expect(link?.getAttribute('href')).toBe('/messages');
    expect(link?.getAttribute('aria-label')).toBe('Messages');
    expect(link?.textContent?.trim()).toBe('');
    expect(link?.querySelector('app-icon[name="mail"] svg')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
  });

  it('fetches the unread count after sign-in and shows it as a badge named in the link', async () => {
    currentUser.set({ id: '1', email: 'jan@example.com', displayName: 'Jan K', roles: [] });
    const element = await render();

    TestBed.inject(HttpTestingController)
      .expectOne(`${environment.apiUrl}/threads/unread-count`)
      .flush({ count: 2 });
    await TestBed.inject(ApplicationRef).whenStable();

    const link = element.querySelector<HTMLAnchorElement>('header a.app-header__messages');

    expect(link?.getAttribute('aria-label')).toBe('Messages, 2 unread');
    expect(link?.querySelector('.messages-link__badge')?.textContent?.trim()).toBe('2');
  });

  it('asks for no unread count while nobody is logged in', async () => {
    await render();

    TestBed.inject(HttpTestingController).expectNone(`${environment.apiUrl}/threads/unread-count`);
  });

  it('clears the badge when the user logs out', async () => {
    currentUser.set({ id: '1', email: 'jan@example.com', displayName: 'Jan K', roles: [] });
    const element = await render();

    TestBed.inject(HttpTestingController)
      .expectOne(`${environment.apiUrl}/threads/unread-count`)
      .flush({ count: 2 });
    currentUser.set(null);
    await TestBed.inject(ApplicationRef).whenStable();
    currentUser.set({ id: '2', email: 'ola@example.com', displayName: 'Ola N', roles: [] });
    await TestBed.inject(ApplicationRef).whenStable();

    const link = element.querySelector<HTMLAnchorElement>('header a.app-header__messages');

    expect(link?.getAttribute('aria-label')).toBe('Messages');
    expect(link?.querySelector('.messages-link__badge')).toBeNull();
    TestBed.inject(HttpTestingController).expectOne(`${environment.apiUrl}/threads/unread-count`);
  });

  it('refreshes the unread count after a route change', async () => {
    const { main } = await renderSignedIn();
    const httpMock = TestBed.inject(HttpTestingController);

    httpMock.expectOne(`${environment.apiUrl}/threads/unread-count`).flush({ count: 0 });
    await navigate('/profile');

    httpMock.expectOne(`${environment.apiUrl}/threads/unread-count`).flush({ count: 1 });
    await TestBed.inject(ApplicationRef).whenStable();

    expect(main.ownerDocument.querySelector('.messages-link__badge')?.textContent?.trim()).toBe(
      '1',
    );
  });

  it('refreshes the general config after a route change so a new warning shows', async () => {
    await renderSignedIn();
    const httpMock = TestBed.inject(HttpTestingController);

    await navigate('/profile');

    httpMock.expectOne(`${environment.apiUrl}/configuration/general`);
  });

  it('asks for no general config on a route change while nobody is logged in', async () => {
    await render();

    await navigate('/profile');

    TestBed.inject(HttpTestingController).expectNone(`${environment.apiUrl}/configuration/general`);
  });

  it('shows no warning banner while there is no pending warning', async () => {
    const { main } = await renderSignedIn();

    expect(main.ownerDocument.querySelector('app-warning-banner app-alert')).toBeNull();
  });

  it('shows the pending warning as a banner above main', async () => {
    const user: CurrentUser = {
      id: '1',
      email: 'jan@example.com',
      displayName: 'Jan K',
      roles: [],
    };
    const { main } = await renderSignedIn();

    TestBed.inject(ConfigurationService).loadGeneral().subscribe();
    TestBed.inject(HttpTestingController)
      .expectOne(`${environment.apiUrl}/configuration/general`)
      .flush({
        currentUser: user,
        pendingWarning: {
          id: 'warning-1',
          text: 'Please keep the comments civil.',
          createdAt: '2026-12-01T10:00:00Z',
        },
      });

    await vi.waitFor(async () => {
      await TestBed.inject(ApplicationRef).whenStable();

      const banner = main.parentElement?.querySelector('app-warning-banner app-alert');

      expect(banner?.textContent).toContain('Please keep the comments civil.');
      expect(banner!.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  it('links the brand in the header to the home page', async () => {
    currentUser.set({ id: '1', email: 'jan@example.com', displayName: 'Jan K', roles: [] });
    const element = await render();
    const link = element.querySelector<HTMLAnchorElement>('header a.app-header__home');

    expect(link?.getAttribute('href')).toBe('/');
    expect(link?.textContent?.trim()).toBe('PigeonWatch');
  });

  it('logs out from the menu', async () => {
    await openUserMenu();

    menuItems()[2].click();

    expect(logout).toHaveBeenCalledOnce();
  });

  it('opens the language list as a submenu of the Language item', async () => {
    await openUserMenu();

    const item = document.body.querySelector<HTMLElement>('.app-header__language');

    expect(item?.getAttribute('role')).toBe('menuitem');
    expect(item?.getAttribute('aria-haspopup')).toBe('menu');
    expect(item?.textContent?.trim()).toBe('Language');
    expect(item?.querySelector('app-flag')).toBeNull();
    expect(document.body.querySelectorAll('[role="menuitemradio"]').length).toBe(0);

    item?.click();
    await TestBed.inject(ApplicationRef).whenStable();

    const languages = Array.from(document.body.querySelectorAll('[role="menuitemradio"]'));

    expect(item?.getAttribute('aria-expanded')).toBe('true');
    expect(languages.map((language) => language.textContent?.trim())).toEqual([
      'English',
      'Polski',
    ]);
    expect(languages.map((language) => language.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
    ]);
  });

  async function renderSignedIn(): Promise<{ main: HTMLElement }> {
    currentUser.set({ id: '1', email: 'jan@example.com', displayName: 'Jan K', roles: [] });
    const element = await render();

    return { main: element.querySelector('main')! };
  }

  async function navigate(url: string): Promise<void> {
    await TestBed.inject(Router).navigateByUrl(url);
    await TestBed.inject(ApplicationRef).whenStable();
  }

  it('widens main on a route whose data asks for the wide layout', async () => {
    const { main } = await renderSignedIn();

    await navigate('/');

    expect(main.classList).toContain('app-main--wide');
    expect(main.classList).not.toContain('app-main--roomy');
  });

  it('gives main the roomy layout on a route whose data asks for it', async () => {
    const { main } = await renderSignedIn();

    await navigate('/roomy');

    expect(main.classList).toContain('app-main--roomy');
    expect(main.classList).not.toContain('app-main--wide');
  });

  it('keeps the default layout on a route without a layout value', async () => {
    const { main } = await renderSignedIn();

    await navigate('/');
    await navigate('/profile');

    expect(main.classList).not.toContain('app-main--wide');
    expect(main.classList).not.toContain('app-main--roomy');
  });

  it('makes main fill the viewport height on a route whose data asks for it', async () => {
    const { main } = await renderSignedIn();

    await navigate('/fill');

    expect(main.classList).toContain('app-main--fill');
    expect(main.classList).not.toContain('app-main--fill-xl');
  });

  it('makes main fill the height only from the xl breakpoint on a route whose fill is xl', async () => {
    const { main } = await renderSignedIn();

    await navigate('/fill-xl');

    expect(main.classList).toContain('app-main--fill-xl');
    expect(main.classList).not.toContain('app-main--fill');
  });

  it('does not make main fill the height on a route without the fill flag', async () => {
    const { main } = await renderSignedIn();

    await navigate('/fill');
    await navigate('/profile');

    expect(main.classList).not.toContain('app-main--fill');
  });

  it('declares the wide layout on the home, report, sighting list, sighting edit, sighting detail, messages and admin routes among product routes', () => {
    const wide = routes
      .filter((route) => !devRoutes.includes(route))
      .filter((route) => route.data?.['layout'] === 'wide');

    expect(wide.map((route) => route.path ?? route.matcher?.name)).toEqual([
      '',
      'sightings/new',
      'sightings/list',
      'sightings/:id/edit',
      'sightings/:id',
      'messagesUrlMatcher',
      'admin/users',
      'admin/users/:id',
    ]);
  });

  it('declares no layout on any other product route', () => {
    const others = routes
      .filter((route) => !devRoutes.includes(route))
      .filter((route) => route.data?.['layout'] !== undefined && route.data['layout'] !== 'wide');

    expect(others).toEqual([]);
  });
});
