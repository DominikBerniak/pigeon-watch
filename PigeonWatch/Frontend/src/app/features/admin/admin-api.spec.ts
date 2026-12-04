import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { AdminApi } from './admin-api';
import { AdminThreadPage, AdminUser, AdminUserPage, UserBanState } from './admin.types';

const usersUrl = `${environment.apiUrl}/admin/users`;
const userId = '7d1c2a40-0000-0000-0000-000000000002';

const banState: UserBanState = {
  isBanned: true,
  endsAt: '2026-12-10T22:59:59.999Z',
  reason: 'Spam',
  bannedAt: '2026-12-02T10:00:00Z',
};

describe('AdminApi', () => {
  let api: AdminApi;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(AdminApi);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('searches users by a trimmed display name, page and page size', () => {
    const page: AdminUserPage = { items: [], totalCount: 0 };
    let result: AdminUserPage | undefined;

    api.searchUsers('  bo ', 2, 30).subscribe((value) => (result = value));
    const request = httpMock.expectOne((candidate) => candidate.url === usersUrl);
    request.flush(page);

    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('query')).toBe('bo');
    expect(request.request.params.get('page')).toBe('2');
    expect(request.request.params.get('pageSize')).toBe('30');
    expect(result).toEqual(page);
  });

  it('leaves the query out when the search is blank', () => {
    api.searchUsers('   ', 1, 10).subscribe();
    const request = httpMock.expectOne((candidate) => candidate.url === usersUrl);
    request.flush({ items: [], totalCount: 0 });

    expect(request.request.params.has('query')).toBe(false);
    expect(request.request.params.get('page')).toBe('1');
    expect(request.request.params.get('pageSize')).toBe('10');
  });

  it('reads one user by id', () => {
    const user: AdminUser = {
      id: userId,
      displayName: 'Bob',
      createdAt: '2026-10-01T10:00:00Z',
      isAdmin: false,
      activeBan: null,
      bans: [],
      warningCount: 0,
      unacknowledgedWarningCount: 0,
    };
    let result: AdminUser | undefined;

    api.user(userId).subscribe((value) => (result = value));
    const request = httpMock.expectOne(`${usersUrl}/${userId}`);
    request.flush(user);

    expect(request.request.method).toBe('GET');
    expect(result).toEqual(user);
  });

  it('bans a user with an end instant and a reason', () => {
    let result: UserBanState | undefined;

    api
      .ban(userId, { endsAt: banState.endsAt!, reason: 'Spam' })
      .subscribe((value) => (result = value));
    const request = httpMock.expectOne(`${usersUrl}/${userId}/ban`);
    request.flush(banState);

    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ endsAt: banState.endsAt, reason: 'Spam' });
    expect(result).toEqual(banState);
  });

  it('bans a user permanently without an end instant', () => {
    api.ban(userId, { reason: 'Spam' }).subscribe();
    const request = httpMock.expectOne(`${usersUrl}/${userId}/ban`);
    request.flush({ ...banState, endsAt: null });

    expect(request.request.body).toEqual({ reason: 'Spam' });
  });

  it('lifts a ban', () => {
    api.unban(userId).subscribe();
    const request = httpMock.expectOne(`${usersUrl}/${userId}/unban`);
    request.flush({ isBanned: false, endsAt: null, reason: null, bannedAt: null });

    expect(request.request.method).toBe('POST');
    expect(request.request.body).toBeNull();
  });

  it('reads a page of the admin conversation with a user', () => {
    api.messages(userId, 3).subscribe();
    const request = httpMock.expectOne(
      (candidate) => candidate.url === `${usersUrl}/${userId}/messages`,
    );
    request.flush({ items: [], totalCount: 0 });

    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('page')).toBe('3');
  });

  it('posts a message or a warning to a user', () => {
    api.postMessage(userId, 'Please stop.', true).subscribe();
    const request = httpMock.expectOne(`${usersUrl}/${userId}/messages`);
    request.flush({
      id: 'message-1',
      text: 'Please stop.',
      createdAt: '2026-12-02T10:00:00Z',
      isFromAdmin: true,
      isWarning: true,
      acknowledgedAt: null,
    });

    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ text: 'Please stop.', isWarning: true });
  });

  it('marks the admin side of a conversation read', () => {
    api.markRead(userId, '2026-12-02T10:00:00Z').subscribe();
    const request = httpMock.expectOne(`${usersUrl}/${userId}/read`);
    request.flush(null, { status: 204, statusText: 'No Content' });

    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ seenAt: '2026-12-02T10:00:00Z' });
  });

  it('lists the admin conversations by page', () => {
    const page: AdminThreadPage = {
      items: [
        {
          userId,
          displayName: 'Bob',
          lastMessageAt: '2026-12-02T10:00:00Z',
          hasUnread: true,
        },
      ],
      totalCount: 1,
    };
    let result: AdminThreadPage | undefined;

    api.threads(1).subscribe((value) => (result = value));
    const request = httpMock.expectOne(
      (candidate) => candidate.url === `${environment.apiUrl}/admin/threads`,
    );
    request.flush(page);

    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('page')).toBe('1');
    expect(result).toEqual(page);
  });
});
