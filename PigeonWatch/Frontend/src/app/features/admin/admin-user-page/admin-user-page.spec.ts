import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { WritableSignal, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, Observable, Subject, of, throwError } from 'rxjs';
import { SessionService } from '../../../core/auth/session.service';
import { ErrorReportingService } from '../../../core/error-reporting/error-reporting.service';
import { UnreadCountService } from '../../../core/messages/unread-count.service';
import { AdminApi } from '../admin-api';
import { AdminUser, UserBanState } from '../admin.types';
import { AdminConversationDialog } from './admin-conversation-dialog/admin-conversation-dialog';
import { AdminUserPage } from './admin-user-page';
import { BanDialog } from './ban-dialog/ban-dialog';

const member: AdminUser = {
  id: 'user-7',
  displayName: 'Ola',
  createdAt: '2026-10-01T10:00:00Z',
  isAdmin: false,
  activeBan: null,
  bans: [],
  warningCount: 2,
  unacknowledgedWarningCount: 1,
};

const activeBan: UserBanState = {
  isBanned: true,
  endsAt: '2099-01-15T22:59:59.999Z',
  reason: 'Spam',
  bannedAt: '2026-12-01T10:00:00Z',
};

const banned: AdminUser = {
  ...member,
  activeBan,
  bans: [
    {
      id: 'ban-2',
      bannedAt: '2026-12-01T10:00:00Z',
      endsAt: '2099-01-15T22:59:59.999Z',
      reason: 'Spam',
      liftedAt: null,
    },
    {
      id: 'ban-1',
      bannedAt: '2026-11-01T10:00:00Z',
      endsAt: null,
      reason: 'Abuse',
      liftedAt: '2026-11-02T10:00:00Z',
    },
  ],
};

describe('AdminUserPage', () => {
  let user: ReturnType<typeof vi.fn<(id: string) => Observable<AdminUser>>>;
  let unban: ReturnType<typeof vi.fn<(id: string) => Observable<UserBanState>>>;
  let open: ReturnType<typeof vi.fn>;
  let dialogResult: Subject<UserBanState | undefined>;
  let currentUser: WritableSignal<{ id: string } | null>;
  let report: ReturnType<typeof vi.fn>;
  let messages: ReturnType<typeof vi.fn>;
  let refreshUnread: ReturnType<typeof vi.fn>;
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    user = vi.fn<(id: string) => Observable<AdminUser>>(() => of(member));
    unban = vi.fn<(id: string) => Observable<UserBanState>>(() =>
      of({ isBanned: false, endsAt: null, reason: null, bannedAt: null }),
    );
    dialogResult = new Subject<UserBanState | undefined>();
    open = vi.fn(() => ({ afterClosed: () => dialogResult }));
    currentUser = signal<{ id: string } | null>({ id: 'admin-1' });
    report = vi.fn();
    messages = vi.fn(() => of({ items: [], totalCount: 0 }));
    refreshUnread = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'admin/users/:id', component: AdminUserPage },
          { path: 'admin/users', children: [] },
        ]),
        {
          provide: AdminApi,
          useValue: {
            user,
            unban,
            messages,
            markRead: () => of(undefined),
            postMessage: () => NEVER,
          },
        },
        { provide: MatDialog, useValue: { open } },
        { provide: SessionService, useValue: { currentUser } },
        { provide: UnreadCountService, useValue: { refresh: refreshUnread } },
        { provide: ErrorReportingService, useValue: { report } },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  async function visit(id = 'user-7'): Promise<HTMLElement> {
    await harness.navigateByUrl(`/admin/users/${id}`);
    await settle();

    return harness.routeNativeElement as HTMLElement;
  }

  async function settle(): Promise<void> {
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();
    await harness.fixture.whenStable();
  }

  function headerButtons(root: HTMLElement): string[] {
    return [...root.querySelectorAll('app-page-card header.page-card__header button')].map(
      (button) => button.textContent?.trim() ?? '',
    );
  }

  it('loads the user by id and shows the name, join date, counts and empty history', async () => {
    const root = await visit();

    expect(user).toHaveBeenCalledExactlyOnceWith('user-7');
    expect(root.querySelector('h1')?.textContent?.trim()).toBe('Ola');
    expect(root.textContent).toContain('Joined Oct 1, 2026');
    expect(root.querySelector('.admin-user__warnings')?.textContent?.trim()).toBe(
      'Warnings: 2, not acknowledged: 1',
    );
    expect(root.textContent).toContain('No bans yet.');
    expect(root.querySelector('.user-badges__badge--banned')).toBeNull();
  });

  it('links back to the moderation page', async () => {
    const root = await visit();
    const back = root.querySelector<HTMLAnchorElement>('mat-card-actions a');

    expect(back?.textContent?.trim()).toBe('Back to moderation');
    expect(back?.getAttribute('href')).toBe('/admin/users');
  });

  it('offers Ban for a member and opens the ban dialog for that user', async () => {
    const root = await visit();

    expect(headerButtons(root)).toEqual(['Refresh', 'Ban']);

    root.querySelector<HTMLButtonElement>('button.admin-user__ban-button')!.click();

    expect(open).toHaveBeenCalledExactlyOnceWith(BanDialog, {
      data: { userId: 'user-7', displayName: 'Ola' },
      width: 'var(--pw-ban-dialog-width)',
      panelClass: 'ban-dialog-panel',
    });
  });

  it('reloads the user without a loading state and focuses the heading after a ban', async () => {
    const root = await visit();

    root.querySelector<HTMLButtonElement>('button.admin-user__ban-button')!.click();
    user.mockReturnValue(of(banned));
    dialogResult.next(activeBan);
    dialogResult.complete();
    await settle();

    expect(user).toHaveBeenCalledTimes(2);
    expect(root.querySelector('.admin-user__ban')?.textContent).toContain('Reason: Spam');
    expect(headerButtons(root)).toEqual(['Refresh', 'Change ban', 'Unban']);
    await vi.waitFor(() => expect(document.activeElement).toBe(root.querySelector('h1')));
  });

  it('does not reload when the ban dialog is cancelled', async () => {
    const root = await visit();

    root.querySelector<HTMLButtonElement>('button.admin-user__ban-button')!.click();
    dialogResult.next(undefined);
    dialogResult.complete();
    await settle();

    expect(user).toHaveBeenCalledTimes(1);
  });

  it('shows an active ban once, as a danger status with its end and reason, and the history', async () => {
    user.mockReturnValue(of(banned));

    const root = await visit();
    const history = [...root.querySelectorAll('li.admin-user__ban-item')];
    const ban = root.querySelector('.admin-user__ban');

    expect(root.querySelector('.admin-user__ban-state')?.textContent?.trim()).toMatch(
      /^Banned until Jan 15, 2099/,
    );
    expect(ban?.classList).toContain('alert--danger');
    expect(ban?.getAttribute('role')).toBe('status');
    expect(root.querySelector('.user-badges__badge--banned')).toBeNull();
    expect(history).toHaveLength(2);
    expect(history[0].textContent).toContain('Reason: Spam');
    expect(history[1].textContent).toContain('permanently');
    expect(history[1].textContent).toContain('Lifted');
  });

  it('shows a permanent ban', async () => {
    user.mockReturnValue(of({ ...banned, activeBan: { ...activeBan, endsAt: null } }));

    const root = await visit();

    expect(root.querySelector('.admin-user__ban-state')?.textContent?.trim()).toBe(
      'Banned permanently',
    );
  });

  it('lifts the ban, reloads quietly and focuses the heading', async () => {
    user.mockReturnValue(of(banned));

    const root = await visit();

    user.mockReturnValue(of(member));
    root.querySelector<HTMLButtonElement>('button.admin-user__unban-button')!.click();
    await settle();

    expect(unban).toHaveBeenCalledExactlyOnceWith('user-7');
    expect(root.querySelector('.admin-user__ban')).toBeNull();
    expect(headerButtons(root)).toEqual(['Refresh', 'Ban']);
    await vi.waitFor(() => expect(document.activeElement).toBe(root.querySelector('h1')));
  });

  it('keeps Unban busy while it runs', async () => {
    user.mockReturnValue(of(banned));
    unban.mockReturnValue(NEVER);

    const root = await visit();
    const button = root.querySelector<HTMLButtonElement>('button.admin-user__unban-button')!;

    button.click();
    await settle();

    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-disabled')).toBe('true');
  });

  it('reports a forbidden unban and shows the message', async () => {
    const error = new HttpErrorResponse({ status: 403 });

    user.mockReturnValue(of(banned));
    unban.mockReturnValue(throwError(() => error));

    const root = await visit();

    root.querySelector<HTMLButtonElement>('button.admin-user__unban-button')!.click();
    await settle();

    expect(root.querySelector('.admin-user__state app-alert')?.textContent?.trim()).toBe(
      'Only an admin can do this.',
    );
    expect(report).toHaveBeenCalledExactlyOnceWith('api-failure', 'admin.unban', error);
  });

  it('shows an admin target without Ban, warnings or the conversation', async () => {
    user.mockReturnValue(of({ ...member, isAdmin: true }));

    const root = await visit();

    expect(headerButtons(root)).toEqual(['Refresh']);
    expect(root.querySelector('.admin-user__admin-target')?.textContent?.trim()).toBe(
      "Admin accounts can't be messaged, warned or banned.",
    );
    expect(root.querySelector('.user-badges__badge--admin')?.textContent?.trim()).toBe('Admin');
    expect(root.querySelector('app-admin-conversation')).toBeNull();
    expect(messages).not.toHaveBeenCalled();
  });

  it('shows only the state for the admin own account', async () => {
    currentUser.set({ id: 'user-7' });
    user.mockReturnValue(of({ ...banned, isAdmin: true }));

    const root = await visit();

    expect(headerButtons(root)).toEqual(['Refresh']);
    expect(root.querySelector('.admin-user__self')?.textContent?.trim()).toBe(
      "You can't moderate your own account.",
    );
    expect(root.querySelector('app-admin-conversation')).toBeNull();
    expect(root.querySelector('.admin-user__ban')).not.toBeNull();
  });

  it('refreshes the user without a loading state, the conversation and the unread count', async () => {
    const root = await visit();

    expect(user).toHaveBeenCalledTimes(1);
    expect(messages).toHaveBeenCalledTimes(1);
    expect(refreshUnread).not.toHaveBeenCalled();

    user.mockReturnValue(of({ ...member, warningCount: 3 }));
    root.querySelector<HTMLButtonElement>('button.admin-user__refresh-button')!.click();
    await settle();

    expect(user).toHaveBeenCalledTimes(2);
    expect(user).toHaveBeenLastCalledWith('user-7');
    expect(messages).toHaveBeenCalledTimes(2);
    expect(messages).toHaveBeenLastCalledWith('user-7', 1);
    expect(refreshUnread).toHaveBeenCalledTimes(1);
    expect(root.querySelector('app-loading-indicator')).toBeNull();
    expect(root.querySelector('.admin-user__warnings')?.textContent?.trim()).toBe(
      'Warnings: 3, not acknowledged: 1',
    );
    expect(document.activeElement).not.toBe(root.querySelector('h1'));
  });

  function maximizeButton(root: HTMLElement): HTMLButtonElement {
    return root.querySelector<HTMLButtonElement>(
      'app-admin-conversation button.message-thread__expand',
    )!;
  }

  it('opens the conversation in a full screen dialog for the user from its maximize button', async () => {
    const root = await visit();
    const maximize = maximizeButton(root);

    expect(maximize.getAttribute('aria-label')).toBe('Open in full screen');

    maximize.click();

    expect(open).toHaveBeenCalledExactlyOnceWith(AdminConversationDialog, {
      autoFocus: 'dialog',
      width: 'var(--pw-dialog-fullscreen-width)',
      height: 'var(--pw-dialog-fullscreen-height)',
      maxWidth: 'var(--pw-dialog-fullscreen-width)',
      maxHeight: 'var(--pw-dialog-fullscreen-height)',
      data: { userId: 'user-7', displayName: 'Ola', canWarn: true },
    });
  });

  it('reloads the conversation and the user without a loading state once the full screen dialog closes', async () => {
    const root = await visit();

    maximizeButton(root).click();
    user.mockReturnValue(of({ ...member, warningCount: 3 }));
    dialogResult.next(undefined);
    dialogResult.complete();
    await settle();

    expect(user).toHaveBeenCalledTimes(2);
    expect(user).toHaveBeenLastCalledWith('user-7');
    expect(messages).toHaveBeenCalledTimes(2);
    expect(messages).toHaveBeenLastCalledWith('user-7', 1);
    expect(root.querySelector('app-loading-indicator')).toBeNull();
    expect(root.querySelector('.admin-user__warnings')?.textContent?.trim()).toBe(
      'Warnings: 3, not acknowledged: 1',
    );
    expect(document.activeElement).not.toBe(root.querySelector('h1'));
  });

  it('offers the warning button in the conversation of a member', async () => {
    const root = await visit();

    expect(root.querySelector('button.admin-conversation__warn')).not.toBeNull();
  });

  it('shows a loading indicator while the user loads', async () => {
    user.mockReturnValue(NEVER);

    const root = await visit();

    expect(root.querySelector('app-loading-indicator')).not.toBeNull();
    expect(headerButtons(root)).toEqual([]);
  });

  it('shows the not-found state without a report', async () => {
    user.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));

    const root = await visit();

    expect(root.querySelector('app-alert')?.textContent?.trim()).toBe("This user doesn't exist.");
    expect(report).not.toHaveBeenCalled();
  });

  it('reports a load failure, shows the reference and loads again on retry', async () => {
    const error = new HttpErrorResponse({ status: 500, error: { traceId: '00-user-01' } });

    user.mockReturnValueOnce(throwError(() => error));

    const root = await visit();
    const retry = root.querySelector('app-error-retry')!;

    expect(retry.textContent).toContain("We couldn't load this user. Try again.");
    expect(retry.textContent).toContain('00-user-01');
    expect(report).toHaveBeenCalledExactlyOnceWith('api-failure', 'admin.user.load', error);

    retry.querySelector('button')!.click();
    await settle();

    expect(user).toHaveBeenCalledTimes(2);
    expect(root.querySelector('h1')?.textContent?.trim()).toBe('Ola');
  });

  it('loads the next user when the route changes', async () => {
    user.mockImplementation((id) => of({ ...member, id, displayName: `User ${id}` }));

    const root = await visit('a');

    await harness.navigateByUrl('/admin/users/b');
    await settle();

    expect(user).toHaveBeenLastCalledWith('b');
    expect(root.querySelector('h1')?.textContent?.trim()).toBe('User b');
  });
});
