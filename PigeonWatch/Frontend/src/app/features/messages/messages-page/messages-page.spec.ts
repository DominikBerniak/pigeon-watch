import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, WritableSignal, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router, UrlSegment, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { SessionService } from '../../../core/auth/session.service';
import { ErrorReportingService } from '../../../core/error-reporting/error-reporting.service';
import { UnreadCountService } from '../../../core/messages/unread-count.service';
import { PendingWarningService } from '../../../core/moderation/pending-warning.service';
import {
  AdminMessage,
  AdminMessagePage,
  AdminThread,
  ModerationApi,
} from '../../../core/moderation/moderation-api';
import { AdminApi } from '../../admin/admin-api';
import { AdminConversationDialog } from '../../admin/admin-user-page/admin-conversation-dialog/admin-conversation-dialog';
import { AdminThreadListItem, AdminThreadPage, AdminUser } from '../../admin/admin.types';
import {
  SightingMessage,
  SightingMessagePage,
  SightingThread,
  SightingThreadPage,
} from '../../sightings/sighting.types';
import { SightingsApi } from '../../sightings/sightings-api';
import { AdminThreadDialog } from '../admin-thread-dialog/admin-thread-dialog';
import { MessageThreadDialog } from '../message-thread-dialog/message-thread-dialog';
import { MessageThread } from '../message-thread/message-thread';
import { MessagesPage } from './messages-page';
import { messagesUrlMatcher } from './messages-url-matcher';

const minute = 60_000;

@Component({ template: '' })
class SightingRouteStub {}

function threadOf(index: number, overrides: Partial<SightingThread> = {}): SightingThread {
  return {
    id: `thread-${index}`,
    sightingId: `sighting-${index}`,
    sightingName: `Pigeon ${index}`,
    counterpartDisplayName: `Person ${index}`,
    isOwner: index % 2 === 0,
    lastMessageAt: new Date(Date.now() - (index * 60 + 5) * minute).toISOString(),
    hasUnread: false,
    isSightingRemoved: false,
    ...overrides,
  };
}

const message: SightingMessage = {
  id: 'message-1',
  text: 'Is it still there?',
  senderDisplayName: 'Person 1',
  createdAt: new Date(Date.now() - 5 * minute).toISOString(),
  isMine: false,
};

describe('MessagesPage', () => {
  let inbox: ReturnType<typeof vi.fn<(page: number) => Observable<SightingThreadPage>>>;
  let threadMessages: ReturnType<
    typeof vi.fn<
      (sightingId: string, threadId: string, page: number) => Observable<SightingMessagePage>
    >
  >;
  let markThreadRead: ReturnType<
    typeof vi.fn<(sightingId: string, threadId: string, seenAt: string) => Observable<void>>
  >;
  let adminThreadSummary: ReturnType<typeof vi.fn<() => Observable<AdminThread>>>;
  let adminMessages: ReturnType<typeof vi.fn<(page: number) => Observable<AdminMessagePage>>>;
  let adminMarkRead: ReturnType<typeof vi.fn<(seenAt: string) => Observable<void>>>;
  let adminThreads: ReturnType<typeof vi.fn<(page: number) => Observable<AdminThreadPage>>>;
  let adminUser: ReturnType<typeof vi.fn<(userId: string) => Observable<AdminUser>>>;
  let memberMessages: ReturnType<
    typeof vi.fn<(userId: string, page: number) => Observable<AdminMessagePage>>
  >;
  let memberMarkRead: ReturnType<typeof vi.fn<(userId: string, seenAt: string) => Observable<void>>>;
  let isAdmin: WritableSignal<boolean>;
  let report: ReturnType<typeof vi.fn>;
  let refreshCount: ReturnType<typeof vi.fn>;
  let refreshWarnings: ReturnType<typeof vi.fn>;
  let unreadCount: WritableSignal<number>;
  let harness: RouterTestingHarness;

  const first = threadOf(1);
  const unnamed = threadOf(2, { sightingName: null });

  beforeEach(async () => {
    inbox = vi.fn<(page: number) => Observable<SightingThreadPage>>(() =>
      of({ items: [first, unnamed], totalCount: 2 }),
    );
    threadMessages = vi.fn(() => of({ items: [message], totalCount: 1 }));
    markThreadRead = vi.fn(() => of(undefined));
    adminThreadSummary = vi.fn<() => Observable<AdminThread>>(() =>
      throwError(() => new HttpErrorResponse({ status: 404 })),
    );
    adminMessages = vi.fn<(page: number) => Observable<AdminMessagePage>>(() =>
      of({ items: [], totalCount: 0 }),
    );
    adminMarkRead = vi.fn<(seenAt: string) => Observable<void>>(() => of(undefined));
    adminThreads = vi.fn<(page: number) => Observable<AdminThreadPage>>(() =>
      of({ items: [], totalCount: 0 }),
    );
    adminUser = vi.fn<(userId: string) => Observable<AdminUser>>(() =>
      throwError(() => new HttpErrorResponse({ status: 404 })),
    );
    memberMessages = vi.fn<(userId: string, page: number) => Observable<AdminMessagePage>>(() =>
      of({ items: [], totalCount: 0 }),
    );
    memberMarkRead = vi.fn<(userId: string, seenAt: string) => Observable<void>>(() =>
      of(undefined),
    );
    isAdmin = signal(false);
    report = vi.fn();
    refreshCount = vi.fn();
    refreshWarnings = vi.fn();
    unreadCount = signal(0);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { matcher: messagesUrlMatcher, component: MessagesPage },
          { path: 'sightings/:id', component: SightingRouteStub },
        ]),
        {
          provide: SightingsApi,
          useValue: {
            inbox,
            threadMessages,
            sendMessage: (): Observable<SightingMessage> => of(message),
            markThreadRead,
          },
        },
        {
          provide: ModerationApi,
          useValue: {
            thread: adminThreadSummary,
            messages: adminMessages,
            markRead: adminMarkRead,
            reply: (): Observable<AdminMessage> => throwError(() => new Error('not used')),
            acknowledge: (): Observable<AdminMessage> => throwError(() => new Error('not used')),
          },
        },
        {
          provide: AdminApi,
          useValue: {
            threads: adminThreads,
            user: adminUser,
            messages: memberMessages,
            markRead: memberMarkRead,
            postMessage: (): Observable<AdminMessage> => throwError(() => new Error('not used')),
          },
        },
        {
          provide: SessionService,
          useValue: {
            isAdmin: isAdmin.asReadonly(),
            currentUser: signal({ id: 'admin-self', displayName: 'Ada Admin' }).asReadonly(),
          },
        },
        { provide: ErrorReportingService, useValue: { report } },
        {
          provide: UnreadCountService,
          useValue: { refresh: refreshCount, count: unreadCount.asReadonly() },
        },
        { provide: PendingWarningService, useValue: { refresh: refreshWarnings } },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  async function open(url = '/messages'): Promise<HTMLElement> {
    await harness.navigateByUrl(url);
    await settle();

    return harness.routeNativeElement as HTMLElement;
  }

  async function settle(): Promise<void> {
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();
    await harness.fixture.whenStable();
  }

  function rows(root: HTMLElement): HTMLAnchorElement[] {
    return [...root.querySelectorAll<HTMLAnchorElement>('a.messages__thread')];
  }

  function textOf(element: Element | null | undefined): string {
    return element?.textContent?.trim() ?? '';
  }

  function button(root: Element, text: string): HTMLButtonElement | null {
    return (
      [...root.querySelectorAll<HTMLButtonElement>('button')].find(
        (candidate) => textOf(candidate) === text,
      ) ?? null
    );
  }

  function threadView(): MessageThread | null {
    return (harness.routeDebugElement?.query(
      (element) => element.componentInstance instanceof MessageThread,
    )?.componentInstance ?? null) as MessageThread | null;
  }

  it('lists the threads most recent first with counterpart, sighting and last activity', async () => {
    const root = await open();
    const [firstRow, second] = rows(root);

    expect(inbox).toHaveBeenCalledExactlyOnceWith(1);
    expect(textOf(root.querySelector('h1'))).toBe('Messages');
    expect(root.querySelector('nav')?.getAttribute('aria-label')).toBe('Conversations');
    expect(rows(root)).toHaveLength(2);
    expect(textOf(firstRow.querySelector('.messages__counterpart'))).toBe('Person 1');
    expect(textOf(firstRow.querySelector('.messages__sighting'))).toBe('Pigeon 1');
    expect(textOf(firstRow.querySelector('time'))).toBe('1 h ago');
    expect(firstRow.querySelector('time')?.getAttribute('datetime')).toBe(first.lastMessageAt);
    expect(firstRow.querySelector('time')?.hasAttribute('title')).toBe(false);
    expect(
      document.getElementById(
        firstRow.querySelector('time')?.getAttribute('aria-describedby') ?? '',
      )?.textContent,
    ).toMatch(/\d{4}/);
    expect(firstRow.getAttribute('href')).toBe('/messages/sighting-1/thread-1');
    expect(textOf(second.querySelector('.messages__sighting'))).toBe('Unnamed bird');
  });

  it('shows the empty-pane prompt and no conversation while no thread is chosen', async () => {
    const root = await open();

    expect(textOf(root.querySelector('.messages__prompt'))).toBe(
      'Choose a conversation to read it and reply.',
    );
    expect(root.querySelector('app-message-thread')).toBeNull();
    expect(threadMessages).not.toHaveBeenCalled();
    expect(root.querySelector('.messages')?.classList).not.toContain('messages--selected');
  });

  it('shows the empty state when there are no threads', async () => {
    inbox.mockReturnValue(of({ items: [], totalCount: 0 }));

    const root = await open();

    expect(textOf(root.querySelector('nav p'))).toBe(
      "No conversations yet. Open someone else's sighting and message its reporter to start one.",
    );
    expect(root.querySelector('.messages__prompt')).toBeNull();
    expect(button(root, 'Show more')).toBeNull();
  });

  it('shows a load error with its reference, reports it and loads again on retry', async () => {
    inbox.mockReturnValue(
      throwError(
        () => new HttpErrorResponse({ status: 500, error: { traceId: '00-inbox-trace-01' } }),
      ),
    );

    const root = await open();
    const alert = root.querySelector('app-error-retry app-alert');

    expect(alert?.textContent).toContain("We couldn't load your conversations. Try again.");
    expect(alert?.textContent).toContain('00-inbox-trace-01');
    expect(report).toHaveBeenCalledExactlyOnceWith(
      'api-failure',
      'messages.inbox.load',
      expect.any(HttpErrorResponse),
    );

    inbox.mockReturnValue(of({ items: [threadOf(1)], totalCount: 1 }));
    button(root, 'Try again')?.click();
    await settle();

    expect(inbox).toHaveBeenCalledTimes(2);
    expect(root.querySelector('app-error-retry')).toBeNull();
    expect(rows(root)).toHaveLength(1);
  });

  it('does not report an expected status', async () => {
    inbox.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 429 })));

    const root = await open();

    expect(root.querySelector('app-error-retry')).not.toBeNull();
    expect(report).not.toHaveBeenCalled();
  });

  it('shows more threads and appends them without duplicating a repeated one', async () => {
    inbox.mockImplementation((page) =>
      page === 1
        ? of({ items: [threadOf(1), threadOf(2)], totalCount: 4 })
        : of({ items: [threadOf(2), threadOf(3), threadOf(4)], totalCount: 4 }),
    );

    const root = await open();

    button(root, 'Show more')?.click();
    await settle();

    expect(inbox).toHaveBeenLastCalledWith(2);
    expect(rows(root).map((row) => row.dataset['threadId'])).toEqual([
      'thread-1',
      'thread-2',
      'thread-3',
      'thread-4',
    ]);
    expect(button(root, 'Show more')).toBeNull();
  });

  it('shows an inline retry when more threads fail to load', async () => {
    inbox.mockImplementation((page) =>
      page === 1
        ? of({ items: [threadOf(1)], totalCount: 2 })
        : throwError(() => new HttpErrorResponse({ status: 500 })),
    );

    const root = await open();

    button(root, 'Show more')?.click();
    await settle();

    expect(textOf(root.querySelector('.messages__more app-alert'))).toBe(
      "We couldn't load more conversations.",
    );

    inbox.mockReturnValue(of({ items: [threadOf(2)], totalCount: 2 }));
    button(root.querySelector('.messages__more')!, 'Try again')?.click();
    await settle();

    expect(rows(root)).toHaveLength(2);
  });

  it('opens a deep-linked thread in the pane with its sidebar summary', async () => {
    const root = await open('/messages/sighting-1/thread-1');
    const selected = rows(root)[0];

    expect(threadMessages).toHaveBeenCalledExactlyOnceWith('sighting-1', 'thread-1', 1);
    expect(textOf(root.querySelector('app-message-thread h2'))).toBe('Conversation with Person 1');
    expect(textOf(root.querySelector('a.message-thread__sighting'))).toBe('Sighting: Pigeon 1');
    expect(selected.getAttribute('aria-current')).toBe('page');
    expect(selected.classList).toContain('messages__thread--selected');
    expect(rows(root)[1].getAttribute('aria-current')).toBeNull();
    expect(root.querySelector('.messages')?.classList).toContain('messages--selected');
    expect(root.querySelector('.messages__prompt')).toBeNull();
    expect(root.querySelector('a.messages__back')?.getAttribute('href')).toBe('/messages');
  });

  it('opens a thread that is not in the loaded threads with generic labels', async () => {
    const root = await open('/messages/sighting-9/thread-9');

    expect(threadMessages).toHaveBeenCalledExactlyOnceWith('sighting-9', 'thread-9', 1);
    expect(textOf(root.querySelector('app-message-thread h2'))).toBe('Conversation');
    expect(rows(root).some((row) => row.getAttribute('aria-current') === 'page')).toBe(false);
  });

  it('keeps the page and its threads when a thread is chosen and moves focus to the conversation', async () => {
    const root = await open();
    const page = harness.routeDebugElement?.componentInstance;

    await harness.navigateByUrl('/messages/sighting-2/thread-2');
    await settle();

    expect(harness.routeDebugElement?.componentInstance).toBe(page);
    expect(inbox).toHaveBeenCalledTimes(1);
    expect(threadMessages).toHaveBeenCalledExactlyOnceWith('sighting-2', 'thread-2', 1);
    expect(document.activeElement).toBe(root.querySelector('app-message-thread h2'));
  });

  it('switches the pane when another thread is chosen and empties it on the way back', async () => {
    const root = await open('/messages/sighting-1/thread-1');

    await harness.navigateByUrl('/messages/sighting-2/thread-2');
    await settle();

    expect(threadMessages).toHaveBeenLastCalledWith('sighting-2', 'thread-2', 1);
    expect(threadView()).not.toBeNull();

    await harness.navigateByUrl('/messages');
    await settle();

    expect(root.querySelector('app-message-thread')).toBeNull();
    expect(inbox).toHaveBeenCalledTimes(1);
  });

  it('marks unread threads with a dot, bold text and a visually hidden label', async () => {
    inbox.mockReturnValue(
      of({ items: [threadOf(1, { hasUnread: true }), unnamed], totalCount: 2 }),
    );

    const root = await open();
    const [unreadRow, readRow] = rows(root);

    expect(unreadRow.classList).toContain('messages__thread--unread');
    expect(unreadRow.querySelector('.messages__unread-dot')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
    expect(textOf(unreadRow.querySelector('.pw-visually-hidden'))).toBe('Unread');
    expect(textOf(unreadRow.querySelector('.messages__counterpart'))).toBe('Person 1');
    expect(readRow.classList).not.toContain('messages__thread--unread');
    expect(readRow.querySelector('.messages__unread-dot')).toBeNull();
    expect(readRow.querySelector('.pw-visually-hidden')).toBeNull();
    expect(markThreadRead).not.toHaveBeenCalled();
  });

  it('marks the opened thread read after its first page loads and clears its row', async () => {
    inbox.mockReturnValue(
      of({
        items: [threadOf(1, { hasUnread: true }), threadOf(2, { hasUnread: true })],
        totalCount: 2,
      }),
    );

    const root = await open('/messages/sighting-1/thread-1');

    expect(markThreadRead).toHaveBeenCalledExactlyOnceWith(
      'sighting-1',
      'thread-1',
      message.createdAt,
    );
    expect(threadMessages.mock.invocationCallOrder[0]).toBeLessThan(
      markThreadRead.mock.invocationCallOrder[0],
    );
    expect(rows(root)[0].classList).not.toContain('messages__thread--unread');
    expect(rows(root)[1].classList).toContain('messages__thread--unread');
    expect(refreshCount).toHaveBeenCalledOnce();
    expect(inbox).toHaveBeenCalledOnce();
  });

  it('keeps a thread read when the threads arrive after it was marked read', async () => {
    const late = new Subject<SightingThreadPage>();

    inbox.mockReturnValue(late);

    const root = await open('/messages/sighting-1/thread-1');

    expect(markThreadRead).toHaveBeenCalledExactlyOnceWith(
      'sighting-1',
      'thread-1',
      message.createdAt,
    );

    late.next({
      items: [threadOf(1, { hasUnread: true }), threadOf(2, { hasUnread: true })],
      totalCount: 2,
    });
    await settle();

    expect(rows(root)[0].classList).not.toContain('messages__thread--unread');
    expect(rows(root)[1].classList).toContain('messages__thread--unread');
  });

  it('keeps the unread mark and reports when marking read fails', async () => {
    inbox.mockReturnValue(of({ items: [threadOf(1, { hasUnread: true })], totalCount: 1 }));
    markThreadRead.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));

    const root = await open('/messages/sighting-1/thread-1');

    expect(rows(root)[0].classList).toContain('messages__thread--unread');
    expect(refreshCount).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledExactlyOnceWith(
      'api-failure',
      'messages.thread.read',
      expect.any(HttpErrorResponse),
    );
  });

  it('refreshes the unread count on Refresh', async () => {
    const root = await open();

    button(root, 'Refresh')?.click();
    await settle();

    expect(refreshCount).toHaveBeenCalledOnce();
  });

  it('checks for a new admin warning on Refresh', async () => {
    const root = await open();

    expect(refreshWarnings).not.toHaveBeenCalled();

    button(root, 'Refresh')?.click();
    await settle();

    expect(refreshWarnings).toHaveBeenCalledOnce();
  });

  it('puts a Refresh button in the card header', async () => {
    const root = await open();

    expect(root.querySelector('app-page-card header button')).toBe(button(root, 'Refresh'));
  });

  it('refreshes the threads from page 1 and drops the later pages without navigating', async () => {
    inbox.mockImplementation((page) =>
      page === 1
        ? of({ items: [threadOf(1), threadOf(2)], totalCount: 4 })
        : of({ items: [threadOf(3), threadOf(4)], totalCount: 4 }),
    );

    const root = await open();
    const page = harness.routeDebugElement?.componentInstance;

    button(root, 'Show more')?.click();
    await settle();

    expect(rows(root)).toHaveLength(4);

    const refreshed = new Subject<SightingThreadPage>();

    inbox.mockReturnValueOnce(refreshed);
    button(root, 'Refresh')?.click();
    await settle();

    expect(inbox).toHaveBeenLastCalledWith(1);
    expect(root.querySelector('nav app-loading-indicator')).not.toBeNull();
    expect(rows(root)).toHaveLength(0);

    refreshed.next({ items: [threadOf(5), threadOf(1)], totalCount: 3 });
    await settle();

    expect(rows(root).map((row) => row.dataset['threadId'])).toEqual(['thread-5', 'thread-1']);
    expect(button(root, 'Show more')).not.toBeNull();
    expect(TestBed.inject(Router).url).toBe('/messages');
    expect(harness.routeDebugElement?.componentInstance).toBe(page);
    expect(threadMessages).not.toHaveBeenCalled();
  });

  it('refreshes the open thread from its first page and keeps the selection', async () => {
    const root = await open('/messages/sighting-1/thread-1');
    const view = threadView();
    const refreshed = new Subject<SightingThreadPage>();

    inbox.mockReturnValueOnce(refreshed);
    button(root, 'Refresh')?.click();
    await settle();

    expect(inbox).toHaveBeenCalledTimes(2);
    expect(threadMessages).toHaveBeenCalledTimes(2);
    expect(threadMessages).toHaveBeenLastCalledWith('sighting-1', 'thread-1', 1);
    expect(threadView()).toBe(view);
    expect(textOf(root.querySelector('app-message-thread h2'))).toBe('Conversation with Person 1');

    refreshed.next({ items: [first, unnamed], totalCount: 2 });
    await settle();

    expect(rows(root)[0].getAttribute('aria-current')).toBe('page');
    expect(TestBed.inject(Router).url).toBe('/messages/sighting-1/thread-1');
    expect(root.querySelectorAll('li.message-thread__item')).toHaveLength(1);
  });

  it('refreshes after a failed load like Try again', async () => {
    inbox.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));

    const root = await open();

    button(root, 'Refresh')?.click();
    await settle();

    expect(root.querySelector('app-error-retry')).toBeNull();
    expect(rows(root)).toHaveLength(2);
  });

  it('syncs the threads in the background when the unread count changes', async () => {
    const root = await open('/messages/sighting-1/thread-1');
    const view = threadView();
    const synced = new Subject<SightingThreadPage>();
    const newer = threadOf(2, {
      hasUnread: true,
      lastMessageAt: new Date(Date.now() - minute).toISOString(),
    });

    expect(inbox).toHaveBeenCalledOnce();

    inbox.mockReturnValueOnce(synced);
    unreadCount.set(1);
    await settle();

    expect(inbox).toHaveBeenCalledTimes(2);
    expect(inbox).toHaveBeenLastCalledWith(1);
    expect(root.querySelector('nav app-loading-indicator')).toBeNull();
    expect(rows(root).map((row) => row.dataset['threadId'])).toEqual(['thread-1', 'thread-2']);

    synced.next({ items: [newer, first], totalCount: 2 });
    await settle();

    const [top, second] = rows(root);

    expect(rows(root).map((row) => row.dataset['threadId'])).toEqual(['thread-2', 'thread-1']);
    expect(top.classList).toContain('messages__thread--unread');
    expect(textOf(top.querySelector('.pw-visually-hidden'))).toBe('Unread');
    expect(second.getAttribute('aria-current')).toBe('page');
    expect(top.getAttribute('aria-current')).toBeNull();
    expect(root.querySelector('nav app-loading-indicator')).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/messages/sighting-1/thread-1');
    expect(threadView()).toBe(view);
    expect(threadMessages).toHaveBeenCalledOnce();
  });

  it('takes the removed state of the open thread sighting from a background sync', async () => {
    const root = await open('/messages/sighting-1/thread-1');

    expect(root.querySelector('app-message-thread form')).not.toBeNull();

    inbox.mockReturnValueOnce(
      of({ items: [threadOf(1, { isSightingRemoved: true }), threadOf(2)], totalCount: 2 }),
    );
    unreadCount.set(1);
    await settle();

    expect(root.querySelector('app-message-thread form')).toBeNull();
    expect(root.querySelector('app-message-thread app-alert.message-thread__removed')).not.toBeNull();
  });

  it('keeps later pages, adds new threads, takes a later unread mark from the server and updates the total on a sync', async () => {
    inbox.mockImplementation((page) =>
      page === 1
        ? of({ items: [threadOf(1), threadOf(2)], totalCount: 4 })
        : of({ items: [threadOf(3), threadOf(4)], totalCount: 4 }),
    );

    const root = await open('/messages/sighting-1/thread-1');

    button(root, 'Show more')?.click();
    await settle();

    inbox.mockReturnValueOnce(
      of({
        items: [
          threadOf(5, {
            hasUnread: true,
            lastMessageAt: new Date(Date.now() - minute).toISOString(),
          }),
          threadOf(1, { hasUnread: true }),
          threadOf(2, { sightingName: 'Renamed', counterpartDisplayName: 'Someone else' }),
        ],
        totalCount: 5,
      }),
    );
    unreadCount.set(2);
    await settle();

    expect(rows(root).map((row) => row.dataset['threadId'])).toEqual([
      'thread-5',
      'thread-1',
      'thread-2',
      'thread-3',
      'thread-4',
    ]);
    expect(rows(root)[0].classList).toContain('messages__thread--unread');
    expect(rows(root)[1].classList).toContain('messages__thread--unread');
    expect(textOf(rows(root)[2].querySelector('.messages__sighting'))).toBe('Renamed');
    expect(textOf(rows(root)[2].querySelector('.messages__counterpart'))).toBe('Someone else');
    expect(button(root, 'Show more')).toBeNull();
  });

  it('shows a thread read since the inbox loaded as unread again when a later sync says so', async () => {
    inbox.mockReturnValue(
      of({ items: [threadOf(1, { hasUnread: true }), threadOf(2)], totalCount: 2 }),
    );

    const root = await open('/messages/sighting-1/thread-1');

    expect(rows(root)[0].classList).not.toContain('messages__thread--unread');

    inbox.mockReturnValueOnce(
      of({ items: [threadOf(1, { hasUnread: true }), threadOf(2)], totalCount: 2 }),
    );
    unreadCount.set(1);
    await settle();

    expect(rows(root)[0].classList).toContain('messages__thread--unread');
  });

  it('keeps a thread read when a sync that started before it was marked read answers late', async () => {
    const stale = new Subject<SightingThreadPage>();
    const pendingRead = new Subject<void>();

    markThreadRead.mockReturnValue(pendingRead);
    inbox.mockReturnValue(
      of({ items: [threadOf(1, { hasUnread: true }), threadOf(2)], totalCount: 2 }),
    );

    const root = await open('/messages/sighting-1/thread-1');

    inbox.mockReturnValueOnce(stale);
    unreadCount.set(1);
    await settle();

    pendingRead.next();
    pendingRead.complete();
    await settle();

    expect(rows(root)[0].classList).not.toContain('messages__thread--unread');

    stale.next({ items: [threadOf(1, { hasUnread: true }), threadOf(2)], totalCount: 2 });
    await settle();

    expect(rows(root)[0].classList).not.toContain('messages__thread--unread');
  });

  it('cancels an older sync when the count changes again', async () => {
    const root = await open();
    const stale = new Subject<SightingThreadPage>();

    inbox.mockReturnValueOnce(stale);
    unreadCount.set(1);
    await settle();
    inbox.mockReturnValueOnce(
      of({
        items: [threadOf(3, { hasUnread: true, lastMessageAt: new Date().toISOString() })],
        totalCount: 3,
      }),
    );
    unreadCount.set(2);
    await settle();

    expect(stale.observed).toBe(false);
    expect(rows(root).map((row) => row.dataset['threadId'])).toEqual([
      'thread-3',
      'thread-1',
      'thread-2',
    ]);
  });

  it('keeps the threads and reports silently when a sync fails', async () => {
    const root = await open();

    inbox.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));
    unreadCount.set(1);
    await settle();

    expect(rows(root).map((row) => row.dataset['threadId'])).toEqual(['thread-1', 'thread-2']);
    expect(root.querySelector('app-error-retry')).toBeNull();
    expect(root.querySelector('app-alert')).toBeNull();
    expect(report).toHaveBeenCalledExactlyOnceWith(
      'api-failure',
      'messages.inbox.sync',
      expect.any(HttpErrorResponse),
    );
  });

  it('does not report an expected status when a sync fails', async () => {
    await open();

    inbox.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 429 })));
    unreadCount.set(1);
    await settle();

    expect(report).not.toHaveBeenCalled();
  });

  function dialogElement(): HTMLElement | null {
    return document.querySelector<HTMLElement>('app-message-thread-dialog');
  }

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    document
      .querySelectorAll('app-message-thread-dialog, app-admin-thread-dialog')
      .forEach((dialog) => dialog.remove());
  });

  it('opens the chosen thread in a full screen dialog from the maximize button', async () => {
    const root = await open('/messages/sighting-1/thread-1');
    const dialog = TestBed.inject(MatDialog);
    const openSpy = vi.spyOn(dialog, 'open');
    const maximize = root.querySelector<HTMLButtonElement>('button.message-thread__expand')!;

    expect(maximize.getAttribute('aria-label')).toBe('Open in full screen');

    maximize.click();
    await settle();

    expect(openSpy).toHaveBeenCalledExactlyOnceWith(
      MessageThreadDialog,
      expect.objectContaining({
        autoFocus: 'dialog',
        width: 'var(--pw-dialog-fullscreen-width)',
        height: 'var(--pw-dialog-fullscreen-height)',
        maxWidth: 'var(--pw-dialog-fullscreen-width)',
        maxHeight: 'var(--pw-dialog-fullscreen-height)',
        data: { sightingId: 'sighting-1', threadId: 'thread-1', thread: first },
      }),
    );
    expect(textOf(dialogElement()?.querySelector('h2'))).toBe('Conversation with Person 1');
    expect(
      dialogElement()?.querySelector('button.message-thread__expand')?.getAttribute('aria-label'),
    ).toBe('Close');
  });

  it('reloads the pane thread and returns focus to the maximize button once the dialog closes', async () => {
    const root = await open('/messages/sighting-1/thread-1');
    const maximize = root.querySelector<HTMLButtonElement>('button.message-thread__expand')!;

    maximize.focus();
    maximize.click();
    await settle();

    expect(threadMessages).toHaveBeenCalledTimes(2);

    dialogElement()!.querySelector<HTMLButtonElement>('button.message-thread__expand')!.click();
    await vi.waitFor(() => expect(threadMessages).toHaveBeenCalledTimes(3));

    expect(threadMessages).toHaveBeenLastCalledWith('sighting-1', 'thread-1', 1);
    expect(TestBed.inject(Router).url).toBe('/messages/sighting-1/thread-1');
    await vi.waitFor(() => expect(document.activeElement).toBe(maximize));
  });

  it('takes no focus when it opens', async () => {
    const root = await open('/messages/sighting-1/thread-1');

    expect(root.contains(document.activeElement)).toBe(false);
  });

  describe('admin conversation', () => {
    const adminThread: AdminThread = {
      id: 'admin-thread-1',
      lastMessageAt: new Date(Date.now() - 30 * minute).toISOString(),
      hasUnread: true,
      unacknowledgedWarningCount: 1,
    };
    const adminMessage: AdminMessage = {
      id: 'admin-message-1',
      text: 'Hello from the admin.',
      createdAt: adminThread.lastMessageAt,
      isFromAdmin: true,
      isWarning: false,
      acknowledgedAt: null,
    };

    function adminRow(root: HTMLElement): HTMLAnchorElement | null {
      return root.querySelector<HTMLAnchorElement>('a.messages__thread--admin');
    }

    beforeEach(() => {
      adminThreadSummary.mockReturnValue(of(adminThread));
      adminMessages.mockReturnValue(of({ items: [adminMessage], totalCount: 1 }));
    });

    it('asks for the admin conversation in its own request', async () => {
      await open();

      expect(adminThreadSummary).toHaveBeenCalledOnce();
      expect(inbox).toHaveBeenCalledExactlyOnceWith(1);
    });

    it('pins the admin conversation above the threads with its name, last activity and unread mark', async () => {
      const root = await open();
      const row = adminRow(root);

      expect(row).not.toBeNull();
      expect(row?.getAttribute('href')).toBe('/messages/admin');
      expect(textOf(row?.querySelector('.messages__counterpart'))).toBe('PigeonWatch admin');
      expect(row?.querySelector('time')?.getAttribute('datetime')).toBe(adminThread.lastMessageAt);
      expect(textOf(row?.querySelector('time'))).toBe('30 min ago');
      expect(row?.classList).toContain('messages__thread--unread');
      expect(row?.querySelector('.messages__unread-dot')?.getAttribute('aria-hidden')).toBe('true');
      expect(textOf(row?.querySelector('.pw-visually-hidden'))).toBe('Unread');
      expect(
        row!.compareDocumentPosition(root.querySelector('[data-thread-id="thread-1"]')!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('shows no admin row and reports nothing when the member has no admin conversation', async () => {
      adminThreadSummary.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));

      const root = await open();

      expect(adminRow(root)).toBeNull();
      expect(report).not.toHaveBeenCalled();
    });

    it('reports an unexpected failure of the admin conversation and keeps the threads', async () => {
      adminThreadSummary.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));

      const root = await open();

      expect(adminRow(root)).toBeNull();
      expect(rows(root).map((row) => row.dataset['threadId'])).toEqual(['thread-1', 'thread-2']);
      expect(report).toHaveBeenCalledExactlyOnceWith(
        'api-failure',
        'messages.admin.load',
        expect.any(HttpErrorResponse),
      );
    });

    it('replaces the empty text with the prompt when only the admin conversation exists', async () => {
      inbox.mockReturnValue(of({ items: [], totalCount: 0 }));

      const root = await open();

      expect(adminRow(root)).not.toBeNull();
      expect(root.textContent).not.toContain('No conversations yet.');
      expect(textOf(root.querySelector('.messages__prompt'))).toBe(
        'Choose a conversation to read it and reply.',
      );
    });

    it('re-syncs the admin row in the background when the unread count changes', async () => {
      adminThreadSummary.mockReturnValue(of({ ...adminThread, hasUnread: false }));

      const root = await open();

      expect(adminRow(root)?.classList).not.toContain('messages__thread--unread');

      adminThreadSummary.mockReturnValue(of(adminThread));
      unreadCount.set(1);
      await settle();

      expect(adminThreadSummary).toHaveBeenCalledTimes(2);
      expect(adminRow(root)?.classList).toContain('messages__thread--unread');
    });

    it('shows the admin row once a sync finds a new admin conversation', async () => {
      adminThreadSummary.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));

      const root = await open();

      adminThreadSummary.mockReturnValue(of(adminThread));
      unreadCount.set(1);
      await settle();

      expect(adminRow(root)).not.toBeNull();
    });

    it('reloads the admin row on Refresh', async () => {
      const root = await open();

      button(root, 'Refresh')?.click();
      await settle();

      expect(adminThreadSummary).toHaveBeenCalledTimes(2);
    });

    it('opens the admin conversation at /messages/admin, selects its row and clears its unread mark once read', async () => {
      const root = await open('/messages/admin');
      const row = adminRow(root);

      expect(root.querySelector('app-admin-thread')).not.toBeNull();
      expect(root.querySelector('app-message-thread')).toBeNull();
      expect(adminMessages).toHaveBeenCalledExactlyOnceWith(1);
      expect(adminMarkRead).toHaveBeenCalledExactlyOnceWith(adminMessage.createdAt);
      expect(row?.getAttribute('aria-current')).toBe('page');
      expect(row?.classList).toContain('messages__thread--selected');
      expect(row?.classList).not.toContain('messages__thread--unread');
      expect(rows(root).filter((element) => element.getAttribute('aria-current'))).toEqual([row]);
      expect(root.querySelector('.messages')?.classList).toContain('messages--selected');
      expect(root.querySelector('a.messages__back')?.getAttribute('href')).toBe('/messages');
      expect(root.querySelector('.messages__prompt')).toBeNull();
      expect(threadMessages).not.toHaveBeenCalled();
    });

    it('keeps the admin row read when a sync that started before the read answers late', async () => {
      const stale = new Subject<AdminThread>();
      const pendingRead = new Subject<void>();

      adminMarkRead.mockReturnValue(pendingRead);

      const root = await open('/messages/admin');

      adminThreadSummary.mockReturnValueOnce(stale);
      unreadCount.set(1);
      await settle();

      pendingRead.next();
      pendingRead.complete();
      await settle();

      expect(adminRow(root)?.classList).not.toContain('messages__thread--unread');

      stale.next(adminThread);
      await settle();

      expect(adminRow(root)?.classList).not.toContain('messages__thread--unread');
    });

    it('moves focus to the admin conversation when its row is chosen', async () => {
      const root = await open();

      await harness.navigateByUrl('/messages/admin');
      await settle();

      expect(document.activeElement).toBe(root.querySelector('app-admin-thread h2'));
    });

    it('refreshes the open admin conversation on Refresh', async () => {
      const root = await open('/messages/admin');

      button(root, 'Refresh')?.click();
      await settle();

      expect(adminMessages).toHaveBeenCalledTimes(2);
      expect(adminMessages).toHaveBeenLastCalledWith(1);
    });

    it('opens the admin conversation in a full screen dialog from its maximize button', async () => {
      const root = await open('/messages/admin');
      const openSpy = vi.spyOn(TestBed.inject(MatDialog), 'open');
      const maximize = root.querySelector<HTMLButtonElement>(
        'app-admin-thread button.message-thread__expand',
      )!;

      expect(maximize.getAttribute('aria-label')).toBe('Open in full screen');

      maximize.click();
      await settle();

      const popup = document.querySelector<HTMLElement>('app-admin-thread-dialog');

      expect(openSpy).toHaveBeenCalledExactlyOnceWith(
        AdminThreadDialog,
        expect.objectContaining({
          autoFocus: 'dialog',
          width: 'var(--pw-dialog-fullscreen-width)',
          height: 'var(--pw-dialog-fullscreen-height)',
          maxWidth: 'var(--pw-dialog-fullscreen-width)',
          maxHeight: 'var(--pw-dialog-fullscreen-height)',
        }),
      );
      expect(textOf(popup?.querySelector('h2'))).toBe('Conversation with the PigeonWatch admin');
      expect(
        popup?.querySelector('button.message-thread__expand')?.getAttribute('aria-label'),
      ).toBe('Close');
      expect(popup?.querySelectorAll('li.message-thread__item')).toHaveLength(1);
    });

    it('reloads the pane admin conversation once the full screen dialog closes', async () => {
      const root = await open('/messages/admin');

      root
        .querySelector<HTMLButtonElement>('app-admin-thread button.message-thread__expand')!
        .click();
      await settle();

      expect(adminMessages).toHaveBeenCalledTimes(2);

      document
        .querySelector('app-admin-thread-dialog')!
        .querySelector<HTMLButtonElement>('button.message-thread__expand')!
        .click();
      await vi.waitFor(() => expect(adminMessages).toHaveBeenCalledTimes(3));

      expect(adminMessages).toHaveBeenLastCalledWith(1);
      expect(TestBed.inject(Router).url).toBe('/messages/admin');
    });
  });
});

describe('MessagesPage moderation conversations', () => {
  const memberThread = moderationThreadOf('user-1', 'Ola N', 10, true);
  const quietThread = moderationThreadOf('user-2', 'Ewa B', 90, false);
  const member: AdminUser = {
    id: 'user-1',
    displayName: 'Ola N',
    createdAt: new Date(Date.now() - 90 * 24 * 60 * minute).toISOString(),
    isAdmin: false,
    activeBan: null,
    bans: [],
    warningCount: 0,
    unacknowledgedWarningCount: 0,
  };
  const memberMessage: AdminMessage = {
    id: 'member-message-1',
    text: 'Why was my comment removed?',
    createdAt: memberThread.lastMessageAt,
    isFromAdmin: false,
    isWarning: false,
    acknowledgedAt: null,
  };

  let inbox: ReturnType<typeof vi.fn<(page: number) => Observable<SightingThreadPage>>>;
  let adminThreads: ReturnType<typeof vi.fn<(page: number) => Observable<AdminThreadPage>>>;
  let adminUser: ReturnType<typeof vi.fn<(userId: string) => Observable<AdminUser>>>;
  let memberMessages: ReturnType<
    typeof vi.fn<(userId: string, page: number) => Observable<AdminMessagePage>>
  >;
  let memberMarkRead: ReturnType<typeof vi.fn<(userId: string, seenAt: string) => Observable<void>>>;
  let isAdmin: WritableSignal<boolean>;
  let report: ReturnType<typeof vi.fn>;
  let refreshCount: ReturnType<typeof vi.fn>;
  let refreshWarnings: ReturnType<typeof vi.fn>;
  let unreadCount: WritableSignal<number>;
  let harness: RouterTestingHarness;

  function moderationThreadOf(
    userId: string,
    displayName: string,
    ageMinutes: number,
    hasUnread: boolean,
  ): AdminThreadListItem {
    return {
      userId,
      displayName,
      lastMessageAt: new Date(Date.now() - ageMinutes * minute).toISOString(),
      hasUnread,
    };
  }

  beforeEach(async () => {
    inbox = vi.fn<(page: number) => Observable<SightingThreadPage>>(() =>
      of({ items: [threadOf(1)], totalCount: 1 }),
    );
    adminThreads = vi.fn<(page: number) => Observable<AdminThreadPage>>(() =>
      of({ items: [memberThread, quietThread], totalCount: 2 }),
    );
    adminUser = vi.fn<(userId: string) => Observable<AdminUser>>(() => of(member));
    memberMessages = vi.fn<(userId: string, page: number) => Observable<AdminMessagePage>>(() =>
      of({ items: [memberMessage], totalCount: 1 }),
    );
    memberMarkRead = vi.fn<(userId: string, seenAt: string) => Observable<void>>(() =>
      of(undefined),
    );
    isAdmin = signal(true);
    report = vi.fn();
    refreshCount = vi.fn();
    refreshWarnings = vi.fn();
    unreadCount = signal(0);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { matcher: messagesUrlMatcher, component: MessagesPage },
          { path: 'sightings/:id', component: SightingRouteStub },
          { path: 'admin/users', component: SightingRouteStub },
          { path: 'admin/users/:id', component: SightingRouteStub },
        ]),
        {
          provide: SightingsApi,
          useValue: {
            inbox,
            threadMessages: (): Observable<SightingMessagePage> => of({ items: [], totalCount: 0 }),
            sendMessage: (): Observable<SightingMessage> => of(message),
            markThreadRead: (): Observable<void> => of(undefined),
          },
        },
        {
          provide: ModerationApi,
          useValue: {
            thread: (): Observable<AdminThread> =>
              throwError(() => new HttpErrorResponse({ status: 404 })),
            messages: (): Observable<AdminMessagePage> => of({ items: [], totalCount: 0 }),
            markRead: (): Observable<void> => of(undefined),
            reply: (): Observable<AdminMessage> => throwError(() => new Error('not used')),
            acknowledge: (): Observable<AdminMessage> => throwError(() => new Error('not used')),
          },
        },
        {
          provide: AdminApi,
          useValue: {
            threads: adminThreads,
            user: adminUser,
            messages: memberMessages,
            markRead: memberMarkRead,
            postMessage: (): Observable<AdminMessage> => throwError(() => new Error('not used')),
          },
        },
        {
          provide: SessionService,
          useValue: {
            isAdmin: isAdmin.asReadonly(),
            currentUser: signal({ id: 'admin-self', displayName: 'Ada Admin' }).asReadonly(),
          },
        },
        { provide: ErrorReportingService, useValue: { report } },
        {
          provide: UnreadCountService,
          useValue: { refresh: refreshCount, count: unreadCount.asReadonly() },
        },
        { provide: PendingWarningService, useValue: { refresh: refreshWarnings } },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  async function open(url = '/messages'): Promise<HTMLElement> {
    await harness.navigateByUrl(url);
    await settle();

    return harness.routeNativeElement as HTMLElement;
  }

  async function settle(): Promise<void> {
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();
    await harness.fixture.whenStable();
  }

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    document
      .querySelectorAll('app-admin-conversation-dialog')
      .forEach((dialog) => dialog.remove());
  });

  function group(root: HTMLElement): HTMLElement | null {
    return root.querySelector<HTMLElement>('section.messages__moderation');
  }

  function moderationRows(root: HTMLElement): HTMLAnchorElement[] {
    return [...root.querySelectorAll<HTMLAnchorElement>('a.messages__thread--moderation')];
  }

  function textOf(element: Element | null | undefined): string {
    return element?.textContent?.trim() ?? '';
  }

  function button(root: Element, text: string): HTMLButtonElement | null {
    return (
      [...root.querySelectorAll<HTMLButtonElement>('button')].find(
        (candidate) => textOf(candidate) === text,
      ) ?? null
    );
  }

  it('sends no moderation request and shows no group for a member', async () => {
    isAdmin.set(false);

    const root = await open();

    expect(adminThreads).not.toHaveBeenCalled();
    expect(group(root)).toBeNull();
    expect(root.querySelector('[data-thread-id="thread-1"]')).not.toBeNull();
  });

  it('opens no moderation conversation for a member at an admin user url', async () => {
    isAdmin.set(false);

    const root = await open('/messages/admin/user-1');

    expect(adminUser).not.toHaveBeenCalled();
    expect(memberMessages).not.toHaveBeenCalled();
    expect(root.querySelector('app-admin-conversation')).toBeNull();
    expect(root.querySelector('.messages')?.classList).not.toContain('messages--selected');
  });

  it('shows the moderation group above the threads in the order the API returns', async () => {
    const root = await open();
    const rows = moderationRows(root);

    expect(adminThreads).toHaveBeenCalledExactlyOnceWith(1);
    expect(textOf(group(root)?.querySelector('h2'))).toBe('Moderation');
    expect(rows.map((row) => textOf(row.querySelector('.messages__counterpart')))).toEqual([
      'Ola N',
      'Ewa B',
    ]);
    expect(rows[0].getAttribute('href')).toBe('/messages/admin/user-1');
    expect(rows[0].querySelector('time')?.getAttribute('datetime')).toBe(
      memberThread.lastMessageAt,
    );
    expect(textOf(rows[0].querySelector('time'))).toBe('10 min ago');
    expect(
      rows[1].compareDocumentPosition(root.querySelector('[data-thread-id="thread-1"]')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(root.querySelector('a.messages__see-all')).toBeNull();
  });

  it('marks an unread moderation conversation with a dot and a visually hidden label', async () => {
    const root = await open();
    const [unread, read] = moderationRows(root);

    expect(unread.classList).toContain('messages__thread--unread');
    expect(unread.querySelector('.messages__unread-dot')?.getAttribute('aria-hidden')).toBe('true');
    expect(textOf(unread.querySelector('.pw-visually-hidden'))).toBe('Unread');
    expect(read.classList).not.toContain('messages__thread--unread');
    expect(read.querySelector('.messages__unread-dot')).toBeNull();
  });

  it('links to all moderation conversations when there are more than the first page', async () => {
    adminThreads.mockReturnValue(of({ items: [memberThread, quietThread], totalCount: 25 }));

    const root = await open();
    const link = root.querySelector('a.messages__see-all');

    expect(textOf(link)).toBe('See all moderation conversations');
    expect(link?.getAttribute('href')).toBe('/admin/users');
  });

  it('hides the group when there are no moderation conversations', async () => {
    adminThreads.mockReturnValue(of({ items: [], totalCount: 0 }));

    const root = await open();

    expect(group(root)).toBeNull();
  });

  it('reports a failed group, keeps the threads and loads the group again on retry', async () => {
    const error = new HttpErrorResponse({
      status: 500,
      error: { traceId: '00-moderation-01' },
    });

    adminThreads.mockReturnValueOnce(throwError(() => error));

    const root = await open();

    expect(report).toHaveBeenCalledExactlyOnceWith(
      'api-failure',
      'messages.moderation.load',
      error,
    );
    expect(textOf(group(root)?.querySelector('app-error-retry app-alert'))).toContain(
      "We couldn't load the moderation conversations. Try again.",
    );
    expect(textOf(group(root)?.querySelector('app-error-reference'))).toContain('00-moderation-01');
    expect(root.querySelector('[data-thread-id="thread-1"]')).not.toBeNull();

    button(group(root)!, 'Try again')?.click();
    await settle();

    expect(adminThreads).toHaveBeenCalledTimes(2);
    expect(moderationRows(root)).toHaveLength(2);
  });

  it('opens the chosen moderation conversation in the pane with the member name and a moderation page link', async () => {
    const root = await open();

    await harness.navigateByUrl('/messages/admin/user-1');
    await settle();

    const row = moderationRows(root)[0];
    const link = root.querySelector('a.messages__moderation-open');

    expect(adminUser).toHaveBeenCalledExactlyOnceWith('user-1');
    expect(memberMessages).toHaveBeenCalledExactlyOnceWith('user-1', 1);
    expect(root.querySelector('app-admin-conversation')).not.toBeNull();
    expect(textOf(root.querySelector('h2.messages__moderation-name'))).toBe('Ola N');
    expect(textOf(link)).toBe('Open moderation page');
    expect(link?.getAttribute('href')).toBe('/admin/users/user-1');
    expect(row.getAttribute('aria-current')).toBe('page');
    expect(row.classList).toContain('messages__thread--selected');
    expect(root.querySelector('.messages')?.classList).toContain('messages--selected');
    expect(root.querySelector('a.messages__back')?.getAttribute('href')).toBe('/messages');
    expect(root.querySelector('.messages__prompt')).toBeNull();
    expect(document.activeElement).toBe(root.querySelector('h2.messages__moderation-name'));
  });

  it('marks the opened moderation conversation read, clears its dot and refreshes the unread count', async () => {
    const root = await open('/messages/admin/user-1');

    expect(memberMarkRead).toHaveBeenCalledExactlyOnceWith('user-1', memberMessage.createdAt);
    expect(refreshCount).toHaveBeenCalledOnce();
    expect(moderationRows(root)[0].classList).not.toContain('messages__thread--unread');
  });

  it('keeps the moderation row read when a sync that started before the read answers late', async () => {
    const stale = new Subject<AdminThreadPage>();
    const pendingRead = new Subject<void>();

    memberMarkRead.mockReturnValue(pendingRead);

    const root = await open('/messages/admin/user-1');

    adminThreads.mockReturnValueOnce(stale);
    unreadCount.set(1);
    await settle();

    pendingRead.next();
    pendingRead.complete();
    await settle();

    expect(moderationRows(root)[0].classList).not.toContain('messages__thread--unread');

    stale.next({ items: [memberThread, quietThread], totalCount: 2 });
    await settle();

    expect(moderationRows(root)[0].classList).not.toContain('messages__thread--unread');
  });

  it('offers Send as warning for a member and shows no conversation for an admin', async () => {
    const root = await open('/messages/admin/user-1');

    expect(root.querySelector('button.admin-conversation__warn')).not.toBeNull();

    adminUser.mockReturnValue(of({ ...member, id: 'user-2', displayName: 'Ewa B', isAdmin: true }));
    await harness.navigateByUrl('/messages/admin/user-2');
    await settle();

    expect(textOf(root.querySelector('h2.messages__moderation-name'))).toBe('Ewa B');
    expect(textOf(root.querySelector('.messages__moderation-admin-target'))).toBe(
      "Admin accounts can't be messaged, warned or banned.",
    );
    expect(root.querySelector('app-admin-conversation')).toBeNull();
  });

  it('reports a failed member lookup and loads it again on retry', async () => {
    const error = new HttpErrorResponse({ status: 500 });

    adminUser.mockReturnValueOnce(throwError(() => error));

    const root = await open('/messages/admin/user-1');

    expect(report).toHaveBeenCalledExactlyOnceWith(
      'api-failure',
      'messages.moderation.user',
      error,
    );
    expect(root.querySelector('app-admin-conversation')).toBeNull();
    expect(textOf(root.querySelector('h2.messages__moderation-name'))).toBe('Ola N');

    button(root.querySelector('.messages__pane')!, 'Try again')?.click();
    await settle();

    expect(adminUser).toHaveBeenCalledTimes(2);
    expect(root.querySelector('app-admin-conversation')).not.toBeNull();
  });

  it('re-syncs the group in the background when the unread count changes', async () => {
    const root = await open();

    adminThreads.mockReturnValue(
      of({ items: [memberThread, { ...quietThread, hasUnread: true }], totalCount: 2 }),
    );
    unreadCount.set(2);
    await settle();

    expect(adminThreads).toHaveBeenCalledTimes(2);
    expect(moderationRows(root)[1].classList).toContain('messages__thread--unread');
  });

  it('reloads the group and the open moderation conversation on Refresh', async () => {
    const root = await open('/messages/admin/user-1');

    button(root, 'Refresh')?.click();
    await settle();

    expect(adminThreads).toHaveBeenCalledTimes(2);
    expect(memberMessages).toHaveBeenCalledTimes(2);
    expect(memberMessages).toHaveBeenLastCalledWith('user-1', 1);
    expect(adminUser).toHaveBeenCalledOnce();
    expect(inbox).toHaveBeenCalledTimes(2);
  });

  it('opens the moderation conversation in a full screen dialog with the member from its maximize button', async () => {
    const root = await open('/messages/admin/user-1');
    const openSpy = vi.spyOn(TestBed.inject(MatDialog), 'open');
    const maximize = root.querySelector<HTMLButtonElement>(
      'app-admin-conversation button.message-thread__expand',
    )!;

    expect(maximize.getAttribute('aria-label')).toBe('Open in full screen');

    maximize.click();
    await settle();

    const popup = document.querySelector<HTMLElement>('app-admin-conversation-dialog');

    expect(openSpy).toHaveBeenCalledExactlyOnceWith(
      AdminConversationDialog,
      expect.objectContaining({
        autoFocus: 'dialog',
        width: 'var(--pw-dialog-fullscreen-width)',
        height: 'var(--pw-dialog-fullscreen-height)',
        maxWidth: 'var(--pw-dialog-fullscreen-width)',
        maxHeight: 'var(--pw-dialog-fullscreen-height)',
        data: { userId: 'user-1', displayName: 'Ola N', canWarn: true },
      }),
    );
    expect(memberMessages).toHaveBeenCalledTimes(2);
    expect(memberMessages).toHaveBeenLastCalledWith('user-1', 1);
    expect(textOf(popup?.querySelector('h2'))).toBe('Conversation with Ola N');
    expect(
      popup?.querySelector('button.message-thread__expand')?.getAttribute('aria-label'),
    ).toBe('Close');
    expect(popup?.querySelector('button.admin-conversation__warn')).not.toBeNull();
  });

  it('reloads the pane moderation conversation once the full screen dialog closes', async () => {
    const root = await open('/messages/admin/user-1');

    root
      .querySelector<HTMLButtonElement>('app-admin-conversation button.message-thread__expand')!
      .click();
    await settle();

    expect(memberMessages).toHaveBeenCalledTimes(2);

    document
      .querySelector('app-admin-conversation-dialog')!
      .querySelector<HTMLButtonElement>('button.message-thread__expand')!
      .click();
    await vi.waitFor(() => expect(memberMessages).toHaveBeenCalledTimes(3));

    expect(memberMessages).toHaveBeenLastCalledWith('user-1', 1);
    expect(adminUser).toHaveBeenCalledOnce();
    expect(TestBed.inject(Router).url).toBe('/messages/admin/user-1');
  });
});

describe('messagesUrlMatcher', () => {
  function segments(...paths: string[]): UrlSegment[] {
    return paths.map((path) => new UrlSegment(path, {}));
  }

  it('matches the inbox and a thread with its ids', () => {
    expect(messagesUrlMatcher(segments('messages'))?.posParams).toBeUndefined();
    expect(messagesUrlMatcher(segments('messages'))?.consumed).toHaveLength(1);

    const thread = messagesUrlMatcher(segments('messages', 's-1', 't-1'));

    expect(thread?.posParams?.['sightingId'].path).toBe('s-1');
    expect(thread?.posParams?.['threadId'].path).toBe('t-1');
  });

  it('matches the admin conversation without thread ids', () => {
    const admin = messagesUrlMatcher(segments('messages', 'admin'));

    expect(admin?.consumed).toHaveLength(2);
    expect(admin?.posParams?.['admin'].path).toBe('admin');
    expect(admin?.posParams?.['sightingId']).toBeUndefined();
    expect(admin?.posParams?.['threadId']).toBeUndefined();
  });

  it('matches a moderation conversation with the member id only', () => {
    const moderation = messagesUrlMatcher(segments('messages', 'admin', 'user-1'));

    expect(moderation?.consumed).toHaveLength(3);
    expect(moderation?.posParams?.['adminUserId'].path).toBe('user-1');
    expect(moderation?.posParams?.['admin']).toBeUndefined();
    expect(moderation?.posParams?.['sightingId']).toBeUndefined();
    expect(moderation?.posParams?.['threadId']).toBeUndefined();
  });

  it('rejects other paths', () => {
    expect(messagesUrlMatcher(segments('messages', 's-1'))).toBeNull();
    expect(messagesUrlMatcher(segments('messages', 'admin', 'x', 'y'))).toBeNull();
    expect(messagesUrlMatcher(segments('messages', 's-1', 't-1', 'x'))).toBeNull();
    expect(messagesUrlMatcher(segments('sightings'))).toBeNull();
    expect(messagesUrlMatcher([])).toBeNull();
  });
});
