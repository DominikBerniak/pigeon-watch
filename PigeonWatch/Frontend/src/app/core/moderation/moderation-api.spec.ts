import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { AdminMessage, AdminMessagePage, AdminThread, ModerationApi } from './moderation-api';

const threadUrl = `${environment.apiUrl}/admin-thread`;

const warning: AdminMessage = {
  id: '6f1c2a40-0000-0000-0000-000000000009',
  text: 'Please keep the comments civil.',
  createdAt: '2026-12-01T10:00:00Z',
  isFromAdmin: true,
  isWarning: true,
  acknowledgedAt: null,
};

describe('ModerationApi', () => {
  let api: ModerationApi;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(ModerationApi);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('reads the caller admin thread summary', () => {
    const thread: AdminThread = {
      id: 'thread-1',
      lastMessageAt: warning.createdAt,
      hasUnread: true,
      unacknowledgedWarningCount: 1,
    };
    let result: AdminThread | undefined;

    api.thread().subscribe((value) => (result = value));
    const request = httpMock.expectOne(threadUrl);
    request.flush(thread);

    expect(request.request.method).toBe('GET');
    expect(result).toEqual(thread);
  });

  it('reads a page of the admin thread messages', () => {
    const page: AdminMessagePage = { items: [warning], totalCount: 1 };
    let result: AdminMessagePage | undefined;

    api.messages(2).subscribe((value) => (result = value));
    const request = httpMock.expectOne(
      (candidate) => candidate.url === `${threadUrl}/messages` && candidate.method === 'GET',
    );
    request.flush(page);

    expect(request.request.params.get('page')).toBe('2');
    expect(result).toEqual(page);
  });

  it('posts a reply', () => {
    api.reply('Sorry, it will not happen again.').subscribe();
    const request = httpMock.expectOne(`${threadUrl}/messages`);
    request.flush({ ...warning, isFromAdmin: false, isWarning: false });

    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ text: 'Sorry, it will not happen again.' });
  });

  it('marks the thread read up to a message time', () => {
    api.markRead(warning.createdAt).subscribe();
    const request = httpMock.expectOne(`${threadUrl}/read`);
    request.flush(null, { status: 204, statusText: 'No Content' });

    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ seenAt: warning.createdAt });
  });

  it('acknowledges a warning by its id', () => {
    let result: AdminMessage | undefined;

    api.acknowledge(warning.id).subscribe((value) => (result = value));
    const request = httpMock.expectOne(`${threadUrl}/messages/${warning.id}/acknowledge`);
    const acknowledged = { ...warning, acknowledgedAt: '2026-12-01T11:00:00Z' };
    request.flush(acknowledged);

    expect(request.request.method).toBe('POST');
    expect(result).toEqual(acknowledged);
  });
});
