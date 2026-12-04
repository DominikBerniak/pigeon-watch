import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatPaginator } from '@angular/material/paginator';
import { MatSelect, MatSelectChange } from '@angular/material/select';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { ErrorReportingService } from '../../../core/error-reporting/error-reporting.service';
import { AdminApi } from '../admin-api';
import {
  AdminThreadListItem,
  AdminThreadPage,
  AdminUserListItem,
  AdminUserPage,
  defaultAdminUserPageSize,
} from '../admin.types';
import { AdminUsersPage, adminUserSearchDebounceMilliseconds } from './admin-users-page';

function userOf(id: string, overrides: Partial<AdminUserListItem> = {}): AdminUserListItem {
  return {
    id,
    displayName: `User ${id}`,
    isAdmin: false,
    isBanned: false,
    banEndsAt: null,
    warningCount: 0,
    ...overrides,
  };
}

function threadOf(userId: string, hasUnread: boolean): AdminThreadListItem {
  return {
    userId,
    displayName: `User ${userId}`,
    lastMessageAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    hasUnread,
  };
}

describe('AdminUsersPage', () => {
  let searchUsers: ReturnType<
    typeof vi.fn<(query: string, page: number, pageSize: number) => Observable<AdminUserPage>>
  >;
  let threads: ReturnType<typeof vi.fn<(page: number) => Observable<AdminThreadPage>>>;
  let report: ReturnType<typeof vi.fn>;
  let fixture: ComponentFixture<AdminUsersPage>;

  beforeEach(() => {
    searchUsers = vi.fn<(query: string, page: number, pageSize: number) => Observable<AdminUserPage>>(() =>
      of({
        items: [
          userOf('u1', { displayName: 'Ola', warningCount: 2 }),
          userOf('u2', { displayName: 'Ada', isAdmin: true }),
          userOf('u3', {
            displayName: 'Jan',
            isBanned: true,
            banEndsAt: '2099-01-15T22:59:59.999Z',
          }),
          userOf('u4', { displayName: 'Ewa', isBanned: true }),
        ],
        totalCount: 4,
      }),
    );
    threads = vi.fn<(page: number) => Observable<AdminThreadPage>>(() =>
      of({ items: [threadOf('read-1', false), threadOf('unread-1', true)], totalCount: 2 }),
    );
    report = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AdminApi, useValue: { searchUsers, threads } },
        { provide: ErrorReportingService, useValue: { report } },
      ],
    });
  });

  async function open(): Promise<HTMLElement> {
    fixture = TestBed.createComponent(AdminUsersPage);
    await settle();

    return fixture.nativeElement as HTMLElement;
  }

  async function settle(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function searchField(root: HTMLElement): HTMLInputElement {
    return root.querySelector<HTMLInputElement>('input[type="search"]')!;
  }

  function type(root: HTMLElement, value: string): void {
    const field = searchField(root);

    field.value = value;
    field.dispatchEvent(new Event('input'));
  }

  function text(root: HTMLElement, selector: string): string {
    return root.querySelector(selector)?.textContent?.trim() ?? '';
  }

  function paginator(): MatPaginator | null {
    const element = fixture.debugElement.query(By.directive(MatPaginator));

    return element ? (element.componentInstance as MatPaginator) : null;
  }

  function pageSizeSelect(): MatSelect {
    return fixture.debugElement.query(By.css('.admin-users__page-size mat-select'))
      .componentInstance as MatSelect;
  }

  async function choosePageSize(pageSize: number): Promise<void> {
    const select = pageSizeSelect();

    select.selectionChange.emit(new MatSelectChange(select, pageSize));
    await settle();
  }

  async function turnTo(pageIndex: number, pageSize = defaultAdminUserPageSize): Promise<void> {
    const control = paginator();

    if (!control) throw new Error('No paginator');

    control.page.emit({ pageIndex, pageSize, length: control.length, previousPageIndex: 0 });
    await settle();
  }

  function userRows(root: HTMLElement): HTMLAnchorElement[] {
    return [...root.querySelectorAll<HTMLAnchorElement>('.admin-users__users a.admin-users__row')];
  }

  function threadRows(root: HTMLElement): HTMLAnchorElement[] {
    return [
      ...root.querySelectorAll<HTMLAnchorElement>('.admin-users__threads a.admin-users__row'),
    ];
  }

  function usersSection(root: HTMLElement): HTMLElement {
    return root.querySelector<HTMLElement>('[aria-labelledby="admin-users-users-title"]')!;
  }

  function threadsSection(root: HTMLElement): HTMLElement {
    return root.querySelector<HTMLElement>('[aria-labelledby="admin-users-conversations-title"]')!;
  }

  it('shows the Moderation title and loads the first page of users and conversations', async () => {
    const root = await open();

    expect(root.querySelector('h1')?.textContent?.trim()).toBe('Moderation');
    expect(searchUsers).toHaveBeenCalledExactlyOnceWith('', 1, defaultAdminUserPageSize);
    expect(threads).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('lists users with their badges and warning count, each linking to the user page', async () => {
    const root = await open();
    const rows = userRows(root);

    expect(rows.map((row) => row.querySelector('.admin-users__name')?.textContent?.trim())).toEqual([
      'Ola',
      'Ada',
      'Jan',
      'Ewa',
    ]);
    expect(rows[0].getAttribute('href')).toBe('/admin/users/u1');
    expect(rows[0].textContent).toContain('Warnings: 2');
    expect(rows[1].querySelector('.user-badges__badge--admin')?.textContent?.trim()).toBe('Admin');
    expect(rows[2].querySelector('.user-badges__badge--banned')?.textContent?.trim()).toMatch(
      /^Banned until /,
    );
    expect(rows[3].querySelector('.user-badges__badge--banned')?.textContent?.trim()).toBe(
      'Banned permanently',
    );
    expect(rows[0].querySelector('.user-badges__badge--banned')).toBeNull();
  });

  it('lists conversations with the unread ones first and links them to the user page', async () => {
    const root = await open();
    const rows = threadRows(root);

    expect(rows.map((row) => row.getAttribute('href'))).toEqual([
      '/admin/users/unread-1',
      '/admin/users/read-1',
    ]);
    expect(rows[0].classList).toContain('admin-users__row--unread');
    expect(rows[0].textContent).toContain('Unread');
    expect(rows[1].classList).not.toContain('admin-users__row--unread');
    expect(rows[1].textContent).not.toContain('Unread');
  });

  it('shows loading indicators while both lists load', async () => {
    searchUsers.mockReturnValue(NEVER);
    threads.mockReturnValue(NEVER);

    const root = await open();

    expect(usersSection(root).querySelector('app-loading-indicator')).not.toBeNull();
    expect(threadsSection(root).querySelector('app-loading-indicator')).not.toBeNull();
  });

  it('shows the empty states', async () => {
    searchUsers.mockReturnValue(of({ items: [], totalCount: 0 }));
    threads.mockReturnValue(of({ items: [], totalCount: 0 }));

    const root = await open();

    expect(usersSection(root).querySelector('app-alert')?.textContent?.trim()).toBe(
      'No users found.',
    );
    expect(threadsSection(root).querySelector('app-alert')?.textContent?.trim()).toBe(
      'No conversations yet.',
    );
  });

  it('searches by the typed name once typing pauses', async () => {
    const root = await open();

    type(root, ' Ol');
    await settle();
    type(root, ' Ola ');
    await settle();

    expect(searchUsers).toHaveBeenCalledTimes(1);

    await vi.waitFor(() => expect(searchUsers).toHaveBeenCalledTimes(2), {
      timeout: adminUserSearchDebounceMilliseconds * 5,
    });

    expect(searchUsers).toHaveBeenLastCalledWith('Ola', 1, defaultAdminUserPageSize);
  });

  it('searches at once on submit and not again when the pause ends', async () => {
    const root = await open();

    type(root, 'Jan');
    root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();

    expect(searchUsers).toHaveBeenLastCalledWith('Jan', 1, defaultAdminUserPageSize);

    await new Promise((resolve) => setTimeout(resolve, adminUserSearchDebounceMilliseconds * 2));

    expect(searchUsers).toHaveBeenCalledTimes(2);
  });

  it('shows the page size on the left, the page number in the centre and the page buttons on the right', async () => {
    searchUsers.mockReturnValue(of({ items: [userOf('u1')], totalCount: 25 }));

    const root = await open();
    const control = paginator();
    const pager = [...(root.querySelector('.admin-users__pager')?.children ?? [])];

    expect(pager.map((zone) => zone.className.split(' ')[0])).toEqual([
      'admin-users__page-size',
      'admin-users__page-number',
      'mat-mdc-paginator',
    ]);
    expect(pager[2]?.classList.contains('admin-users__page-actions')).toBe(true);
    expect(pageSizeSelect().options.map((option) => option.value as number)).toEqual([10, 20, 30]);
    expect(pageSizeSelect().value).toBe(defaultAdminUserPageSize);
    expect(text(root, '#admin-users-page-size-label')).toBe('Users per page');
    expect(control?.pageSize).toBe(10);
    expect(control?.pageIndex).toBe(0);
    expect(control?.length).toBe(25);
    expect(text(root, '.admin-users__page-number')).toBe('1 / 3');
    expect(root.querySelector('.admin-users__page-number')?.getAttribute('aria-live')).toBe('polite');
    expect(text(root, 'mat-paginator')).toBe('');
    expect(
      [...root.querySelectorAll('mat-paginator button')].map((button) =>
        button.getAttribute('aria-label'),
      ),
    ).toEqual(['First page', 'Previous page', 'Next page', 'Last page']);
  });

  it('requests the chosen page and keeps the page size', async () => {
    searchUsers.mockImplementation((_query, page) =>
      of({ items: [userOf(`p${page}`)], totalCount: 25 }),
    );

    const root = await open();

    root.querySelector<HTMLButtonElement>('mat-paginator button[aria-label="Next page"]')!.click();
    await settle();

    expect(searchUsers).toHaveBeenLastCalledWith('', 2, 10);
    expect(paginator()?.pageIndex).toBe(1);
    expect(text(root, '.admin-users__page-number')).toBe('2 / 3');
  });

  it('returns to the first page when the page size changes', async () => {
    searchUsers.mockReturnValue(of({ items: [userOf('u1')], totalCount: 45 }));

    const root = await open();

    await turnTo(2);
    await choosePageSize(20);

    expect(searchUsers).toHaveBeenLastCalledWith('', 1, 20);
    expect(paginator()?.pageIndex).toBe(0);
    expect(paginator()?.pageSize).toBe(20);
    expect(pageSizeSelect().value).toBe(20);
    expect(text(root, '.admin-users__page-number')).toBe('1 / 3');
  });

  it('keeps the page size and goes back to page 1 on a new search', async () => {
    searchUsers.mockReturnValue(of({ items: [userOf('u1')], totalCount: 45 }));

    const root = await open();

    await choosePageSize(30);
    await turnTo(1, 30);

    expect(searchUsers).toHaveBeenLastCalledWith('', 2, 30);

    type(root, 'Ola');
    root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();

    expect(searchUsers).toHaveBeenLastCalledWith('Ola', 1, 30);
    expect(paginator()?.pageIndex).toBe(0);
  });

  it('asks once for the last page when a later page comes back empty', async () => {
    searchUsers.mockReturnValue(of({ items: [userOf('u1')], totalCount: 25 }));

    const root = await open();

    searchUsers.mockImplementation((_query, page) =>
      of(page === 3 ? { items: [], totalCount: 15 } : { items: [userOf('last')], totalCount: 15 }),
    );
    await turnTo(2);

    expect(searchUsers.mock.calls.map(([, page]) => page)).toEqual([1, 3, 2]);
    expect(paginator()?.pageIndex).toBe(1);
    expect(userRows(root).map((row) => row.getAttribute('href'))).toEqual(['/admin/users/last']);
    expect(text(root, '.admin-users__page-number')).toBe('2 / 2');
  });

  it('falls back to the first page when the last page comes back empty as well', async () => {
    searchUsers.mockReturnValue(of({ items: [userOf('u1')], totalCount: 25 }));

    const root = await open();

    searchUsers.mockImplementation((_query, page) =>
      of(
        page === 3
          ? { items: [], totalCount: 15 }
          : page === 2
            ? { items: [], totalCount: 5 }
            : { items: [userOf('first')], totalCount: 5 },
      ),
    );
    await turnTo(2);

    expect(searchUsers.mock.calls.map(([, page]) => page)).toEqual([1, 3, 2, 1]);
    expect(paginator()?.pageIndex).toBe(0);
    expect(userRows(root).map((row) => row.getAttribute('href'))).toEqual(['/admin/users/first']);
    expect(text(root, '.admin-users__page-number')).toBe('1 / 1');
  });

  it('stops after the first page when every page comes back empty', async () => {
    searchUsers.mockReturnValue(of({ items: [userOf('u1')], totalCount: 25 }));

    const root = await open();

    searchUsers.mockReturnValue(of({ items: [], totalCount: 15 }));
    await turnTo(2);

    expect(searchUsers.mock.calls.map(([, page]) => page)).toEqual([1, 3, 2, 1]);
    expect(userRows(root)).toHaveLength(0);
  });

  it('shows the pager with one page while one page holds every user', async () => {
    searchUsers.mockReturnValue(
      of({ items: [userOf('u1')], totalCount: defaultAdminUserPageSize }),
    );

    const root = await open();

    expect(root.querySelector('.admin-users__pager')).not.toBeNull();
    expect(text(root, '.admin-users__page-number')).toBe('1 / 1');
  });

  it('shows no pager when no user is found or the search failed', async () => {
    searchUsers.mockReturnValue(of({ items: [], totalCount: 0 }));

    const root = await open();

    expect(root.querySelector('.admin-users__pager')).toBeNull();

    searchUsers.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();

    expect(usersSection(root).querySelector('app-error-retry')).not.toBeNull();
    expect(root.querySelector('.admin-users__pager')).toBeNull();
  });

  it('reports a failed search, shows the reference and loads again on retry', async () => {
    const error = new HttpErrorResponse({ status: 500, error: { traceId: '00-users-01' } });

    searchUsers.mockReturnValueOnce(throwError(() => error));

    const root = await open();
    const retry = usersSection(root).querySelector('app-error-retry')!;

    expect(retry.textContent).toContain("We couldn't load this list. Try again.");
    expect(retry.textContent).toContain('00-users-01');
    expect(report).toHaveBeenCalledExactlyOnceWith('api-failure', 'admin.users.search', error);

    retry.querySelector('button')!.click();
    await settle();

    expect(searchUsers).toHaveBeenCalledTimes(2);
    expect(userRows(root)).toHaveLength(4);
  });

  it('reports a failed conversation list and loads it again on retry', async () => {
    const error = new HttpErrorResponse({ status: 403 });

    threads.mockReturnValueOnce(throwError(() => error));

    const root = await open();
    const retry = threadsSection(root).querySelector('app-error-retry')!;

    expect(report).toHaveBeenCalledExactlyOnceWith('api-failure', 'admin.threads.load', error);

    retry.querySelector('button')!.click();
    await settle();

    expect(threads).toHaveBeenCalledTimes(2);
    expect(threadRows(root)).toHaveLength(2);
  });

  it('does not report a rate-limited search', async () => {
    searchUsers.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 429 })));

    const root = await open();

    expect(usersSection(root).querySelector('app-error-retry')).not.toBeNull();
    expect(report).not.toHaveBeenCalled();
  });
});
