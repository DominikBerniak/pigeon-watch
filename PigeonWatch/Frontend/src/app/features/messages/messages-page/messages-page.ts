import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, ParamMap, RouterLink } from '@angular/router';
import {
  EMPTY,
  Observable,
  defer,
  Subject,
  Subscription,
  catchError,
  map,
  merge,
  of,
  skip,
  startWith,
  switchMap,
  tap,
} from 'rxjs';
import { SessionService } from '../../../core/auth/session.service';
import { ErrorReportingService } from '../../../core/error-reporting/error-reporting.service';
import { UnreadCountService } from '../../../core/messages/unread-count.service';
import { PendingWarningService } from '../../../core/moderation/pending-warning.service';
import { AdminThread, ModerationApi } from '../../../core/moderation/moderation-api';
import { TranslatePipe } from '../../../core/resources/translate.pipe';
import { unexpectedTraceId } from '../../../shared/http/problem-details';
import {
  Alert,
  DateTimePipe,
  ErrorReference,
  ErrorRetry,
  LoadingIndicator,
  PageCard,
  Tooltip,
} from '../../../shared/ui';
import { AdminApi } from '../../admin/admin-api';
import {
  adminFailure,
  adminFailureTraceId,
  isReportableAdminFailure,
} from '../../admin/admin-errors';
import { AdminThreadListItem, AdminThreadPage, AdminUser } from '../../admin/admin.types';
import {
  AdminConversationDialog,
  AdminConversationDialogData,
} from '../../admin/admin-user-page/admin-conversation-dialog/admin-conversation-dialog';
import { AdminConversation } from '../../admin/admin-user-page/admin-conversation/admin-conversation';
import {
  MessageContext,
  isReportableMessageFailure,
  messageFailure,
} from '../../sightings/message-errors';
import { SightingAge, sightingAge } from '../../sightings/shared/sighting-age';
import { SightingThread, SightingThreadPage } from '../../sightings/sighting.types';
import { SightingsApi } from '../../sightings/sightings-api';
import { AdminThreadDialog } from '../admin-thread-dialog/admin-thread-dialog';
import { AdminThreadView } from '../admin-thread/admin-thread';
import {
  MessageThreadDialog,
  MessageThreadDialogData,
  fullScreenChatDialogConfig,
} from '../message-thread-dialog/message-thread-dialog';
import { MessageThread } from '../message-thread/message-thread';

type InboxState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly traceId?: string }
  | { readonly kind: 'loaded' };

type MoreState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly traceId?: string };

interface ThreadSelection {
  readonly sightingId: string;
  readonly threadId: string;
}

interface ThreadRow {
  readonly thread: SightingThread;
  readonly age: SightingAge;
  readonly selected: boolean;
}

interface AdminRow {
  readonly thread: AdminThread;
  readonly age: SightingAge;
  readonly selected: boolean;
}

type AdminThreadResult = { readonly thread: AdminThread | null } | null;

type ModerationState =
  | { readonly kind: 'off' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly traceId?: string }
  | { readonly kind: 'loaded'; readonly page: AdminThreadPage; readonly now: Date };

type ModerationTrigger = 'load' | 'sync';

type ModerationUserState =
  | { readonly kind: 'none' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'notFound' }
  | { readonly kind: 'error'; readonly traceId?: string }
  | { readonly kind: 'loaded'; readonly user: AdminUser };

interface ModerationRow {
  readonly thread: AdminThreadListItem;
  readonly age: SightingAge;
  readonly selected: boolean;
}

type ModerationContext =
  | 'messages.moderation.load'
  | 'messages.moderation.sync'
  | 'messages.moderation.user';

@Component({
  selector: 'app-messages-page',
  imports: [
    DateTimePipe,
    MatButtonModule,
    RouterLink,
    TranslatePipe,
    AdminConversation,
    AdminThreadView,
    Alert,
    ErrorReference,
    ErrorRetry,
    LoadingIndicator,
    MessageThread,
    PageCard,
    Tooltip,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './messages-page.html',
  styleUrl: './messages-page.scss',
})
export class MessagesPage {
  private readonly route = inject(ActivatedRoute);
  private readonly sightingsApi = inject(SightingsApi);
  private readonly moderationApi = inject(ModerationApi);
  private readonly adminApi = inject(AdminApi);
  private readonly session = inject(SessionService);
  private readonly reporting = inject(ErrorReportingService);
  private readonly unreadCount = inject(UnreadCountService);
  private readonly pendingWarnings = inject(PendingWarningService);
  private readonly dialog = inject(MatDialog);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly reloads = new Subject<void>();
  private readonly threadView = viewChild(MessageThread);
  private readonly adminView = viewChild(AdminThreadView);
  private readonly moderationView = viewChild(AdminConversation);
  private readonly moderationHeading = viewChild<ElementRef<HTMLElement>>('moderationHeading');
  private readonly moderationReloads = new Subject<void>();
  private readonly moderationUserLoads = signal(0);
  private readonly moderationReadMarks = new Map<string, number>();
  private moderationRequests = 0;
  private loadedPages = 0;
  private moreRequest: Subscription | null = null;
  private readonly readMarks = new Map<string, number>();
  private inboxRequests = 0;
  private adminRequests = 0;
  private adminReadMark: number | null = null;

  protected readonly state = signal<InboxState>({ kind: 'loading' });
  protected readonly threads = signal<readonly SightingThread[]>([]);
  protected readonly totalCount = signal(0);
  protected readonly now = signal(new Date());
  protected readonly more = signal<MoreState>({ kind: 'idle' });
  protected readonly selection = toSignal(this.route.paramMap.pipe(map(selectionOf)), {
    initialValue: null,
  });
  protected readonly adminSelected = toSignal(
    this.route.paramMap.pipe(map((params) => params.has('admin'))),
    { initialValue: false },
  );
  private readonly moderationUserId = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('adminUserId'))),
    { initialValue: null },
  );
  protected readonly moderationSelected = computed(() =>
    this.session.isAdmin() ? this.moderationUserId() : null,
  );
  protected readonly paneSelected = computed(
    () => this.selection() !== null || this.adminSelected() || this.moderationSelected() !== null,
  );
  protected readonly moderation = signal<ModerationState>({ kind: 'off' });
  protected readonly moderationRows = computed<readonly ModerationRow[]>(() => {
    const state = this.moderation();

    if (state.kind !== 'loaded') return [];

    const selected = this.moderationSelected();

    return state.page.items.map((thread) => ({
      thread,
      age: sightingAge(thread.lastMessageAt, state.now),
      selected: thread.userId === selected,
    }));
  });
  protected readonly moderationShown = computed(() => {
    const state = this.moderation();

    if (state.kind === 'off') return false;

    return state.kind !== 'loaded' || state.page.items.length > 0;
  });
  protected readonly moderationHasMore = computed(() => {
    const state = this.moderation();

    return state.kind === 'loaded' && state.page.items.length < state.page.totalCount;
  });
  protected readonly moderationErrorTraceId = computed(() => {
    const state = this.moderation();

    return state.kind === 'error' ? (state.traceId ?? null) : null;
  });
  protected readonly moderationUser = signal<ModerationUserState>({ kind: 'loading' });
  protected readonly moderationTarget = computed(() => {
    const state = this.moderationUser();

    return state.kind === 'loaded' ? state.user : null;
  });
  protected readonly moderationName = computed(() => {
    const target = this.moderationTarget();

    if (target) return target.displayName;

    const selected = this.moderationSelected();
    const row = this.moderationRows().find((candidate) => candidate.thread.userId === selected);

    return row?.thread.displayName ?? null;
  });
  protected readonly moderationTargetIsSelf = computed(() => {
    const target = this.moderationTarget();

    return target !== null && target.id === this.session.currentUser()?.id;
  });
  protected readonly moderationUserTraceId = computed(() => {
    const state = this.moderationUser();

    return state.kind === 'error' ? (state.traceId ?? null) : null;
  });
  protected readonly adminThread = signal<AdminThread | null>(null);
  protected readonly adminRow = computed<AdminRow | null>(() => {
    const thread = this.adminThread();

    if (!thread) return null;

    return {
      thread,
      age: sightingAge(thread.lastMessageAt, this.now()),
      selected: this.adminSelected(),
    };
  });
  protected readonly selectedThread = computed(() => {
    const selection = this.selection();

    if (!selection) return null;

    return (
      this.threads().find(
        (thread) => thread.id === selection.threadId && thread.sightingId === selection.sightingId,
      ) ?? null
    );
  });
  protected readonly rows = computed<readonly ThreadRow[]>(() => {
    const now = this.now();
    const selection = this.selection();

    return this.threads().map((thread) => ({
      thread,
      age: sightingAge(thread.lastMessageAt, now),
      selected:
        selection !== null &&
        thread.id === selection.threadId &&
        thread.sightingId === selection.sightingId,
    }));
  });
  protected readonly hasMore = computed(() => this.threads().length < this.totalCount());
  protected readonly promptShown = computed(
    () =>
      this.state().kind === 'loaded' &&
      (this.threads().length > 0 ||
        this.adminThread() !== null ||
        this.moderationRows().length > 0),
  );
  protected readonly loadErrorTraceId = computed(() => {
    const state = this.state();

    return state.kind === 'error' ? (state.traceId ?? null) : null;
  });
  protected readonly moreErrorTraceId = computed(() => {
    const more = this.more();

    return more.kind === 'error' ? (more.traceId ?? null) : null;
  });

  constructor() {
    this.reloads
      .pipe(
        startWith(undefined),
        tap(() => this.resetInbox()),
        switchMap(() =>
          this.inboxPage(1).pipe(
            map((page): SightingThreadPage | InboxState => page),
            catchError((error: unknown) => of(this.loadFailure(error))),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((result) => {
        if ('items' in result) {
          this.applyFirstPage(result);

          return;
        }

        this.state.set(result);
      });

    this.route.paramMap
      .pipe(map(selectionOf), skip(1), takeUntilDestroyed())
      .subscribe((selection) => {
        if (selection) {
          afterNextRender(() => this.threadView()?.focusHeading(), { injector: this.injector });
        }
      });

    this.route.paramMap
      .pipe(
        map((params) => params.has('admin')),
        skip(1),
        takeUntilDestroyed(),
      )
      .subscribe((admin) => {
        if (admin) {
          afterNextRender(() => this.adminView()?.focusHeading(), { injector: this.injector });
        }
      });

    merge(of(undefined), this.reloads, toObservable(this.unreadCount.count).pipe(skip(1)))
      .pipe(
        switchMap(() => this.adminThreadSummary()),
        takeUntilDestroyed(),
      )
      .subscribe((result) => {
        if (result) this.adminThread.set(result.thread);
      });

    merge(
      toObservable(this.unreadCount.count).pipe(
        skip(1),
        map(() => true),
      ),
      this.reloads.pipe(map(() => false)),
    )
      .pipe(
        switchMap((sync) => (sync ? this.syncFirstPage() : EMPTY)),
        takeUntilDestroyed(),
      )
      .subscribe((page) => this.mergeFirstPage(page));

    merge(
      of<ModerationTrigger>('load'),
      this.reloads.pipe(map((): ModerationTrigger => 'load')),
      this.moderationReloads.pipe(map((): ModerationTrigger => 'load')),
      toObservable(this.unreadCount.count).pipe(
        skip(1),
        map((): ModerationTrigger => 'sync'),
      ),
    )
      .pipe(
        switchMap((trigger) => this.moderationLoad(trigger)),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.moderation.set(state));

    toObservable(
      computed(() => ({ userId: this.moderationSelected(), load: this.moderationUserLoads() })),
    )
      .pipe(
        switchMap(({ userId }) => this.moderationUserLoad(userId)),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.moderationUser.set(state));

    this.route.paramMap
      .pipe(
        map((params) => params.get('adminUserId')),
        skip(1),
        takeUntilDestroyed(),
      )
      .subscribe((userId) => {
        if (userId) {
          afterNextRender(() => this.moderationHeading()?.nativeElement.focus(), {
            injector: this.injector,
          });
        }
      });

    this.destroyRef.onDestroy(() => this.moreRequest?.unsubscribe());
  }

  protected retry(): void {
    this.reloads.next();
  }

  protected refresh(): void {
    this.reloads.next();
    this.threadView()?.reload();
    this.adminView()?.reload();
    this.moderationView()?.reload();

    if (this.moderationUser().kind === 'error') this.retryModerationUser();

    this.unreadCount.refresh();
    this.pendingWarnings.refresh();
  }

  protected retryModeration(): void {
    this.moderationReloads.next();
  }

  protected retryModerationUser(): void {
    this.moderationUserLoads.update((count) => count + 1);
  }

  protected markModerationRowRead(userId: string): void {
    this.moderationReadMarks.set(userId, this.moderationRequests);
    this.moderation.update((state) =>
      state.kind === 'loaded'
        ? {
            ...state,
            page: { ...state.page, items: this.withModerationReadMarks(state.page.items) },
          }
        : state,
    );
  }

  protected markRowRead(threadId: string): void {
    this.readMarks.set(threadId, this.inboxRequests);
    this.threads.update((threads) => this.withReadMarks(threads));
  }

  protected markAdminRowRead(): void {
    this.adminReadMark = this.adminRequests;
    this.adminThread.update((thread) => this.withAdminReadMark(thread));
  }

  protected openFullScreen(selection: ThreadSelection): void {
    this.dialog
      .open<MessageThreadDialog, MessageThreadDialogData>(MessageThreadDialog, {
        ...fullScreenChatDialogConfig,
        data: {
          sightingId: selection.sightingId,
          threadId: selection.threadId,
          thread: this.selectedThread(),
        },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.threadView()?.reload());
  }

  protected openAdminFullScreen(): void {
    this.dialog
      .open(AdminThreadDialog, fullScreenChatDialogConfig)
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.adminView()?.reload());
  }

  protected openModerationFullScreen(userId: string, displayName: string): void {
    this.dialog
      .open<AdminConversationDialog, AdminConversationDialogData>(AdminConversationDialog, {
        ...fullScreenChatDialogConfig,
        data: { userId, displayName, canWarn: true },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.moderationView()?.reload());
  }

  protected showMore(): void {
    if (this.more().kind === 'loading') return;

    const page = this.loadedPages + 1;

    this.more.set({ kind: 'loading' });
    this.moreRequest = this.inboxPage(page).subscribe({
      next: (result) => {
        this.loadedPages = page;
        this.threads.update((threads) => this.withReadMarks(appendNew(threads, result.items)));
        this.totalCount.set(result.totalCount);
        this.more.set({ kind: 'idle' });
      },
      error: (error: unknown) => this.more.set(this.loadFailure(error)),
    });
  }

  private resetInbox(): void {
    this.moreRequest?.unsubscribe();
    this.moreRequest = null;
    this.loadedPages = 0;
    this.readMarks.clear();
    this.state.set({ kind: 'loading' });
    this.more.set({ kind: 'idle' });
  }

  private applyFirstPage(page: SightingThreadPage): void {
    this.loadedPages = 1;
    this.now.set(new Date());
    this.threads.set(this.withReadMarks(appendNew([], page.items)));
    this.totalCount.set(page.totalCount);
    this.state.set({ kind: 'loaded' });
  }

  private syncFirstPage(): Observable<SightingThreadPage> {
    return this.inboxPage(1).pipe(
      catchError((error: unknown) => {
        if (isReportableMessageFailure(error, messageFailure(error))) {
          this.reporting.report(
            'api-failure',
            'messages.inbox.sync' satisfies MessageContext,
            error,
          );
        }

        return EMPTY;
      }),
    );
  }

  private mergeFirstPage(page: SightingThreadPage): void {
    if (this.state().kind !== 'loaded') return;

    this.now.set(new Date());
    this.threads.update((threads) => this.withReadMarks(mergeThreads(threads, page.items)));
    this.totalCount.set(page.totalCount);
  }

  private inboxPage(page: number): Observable<SightingThreadPage> {
    return defer(() => {
      const request = ++this.inboxRequests;

      return this.sightingsApi
        .inbox(page)
        .pipe(tap((result) => this.settleReadMarks(result.items, request)));
    });
  }

  private settleReadMarks(threads: readonly SightingThread[], request: number): void {
    for (const thread of threads) {
      const markedAfter = this.readMarks.get(thread.id);

      if (markedAfter !== undefined && request > markedAfter) this.readMarks.delete(thread.id);
    }
  }

  private withReadMarks(threads: readonly SightingThread[]): readonly SightingThread[] {
    return threads.map((thread) =>
      thread.hasUnread && this.readMarks.has(thread.id) ? { ...thread, hasUnread: false } : thread,
    );
  }

  private adminThreadSummary(): Observable<AdminThreadResult> {
    return defer(() => {
      const request = ++this.adminRequests;

      return this.moderationApi.thread().pipe(
        map((thread): AdminThreadResult => {
          if (this.adminReadMark !== null && request > this.adminReadMark)
            this.adminReadMark = null;

          return { thread: this.withAdminReadMark(thread) };
        }),
        catchError((error: unknown) => of(this.adminThreadFailure(error))),
      );
    });
  }

  private adminThreadFailure(error: unknown): AdminThreadResult {
    const failure = messageFailure(error);

    if (failure.kind === 'notFound') return { thread: null };

    if (isReportableMessageFailure(error, failure)) {
      this.reporting.report('api-failure', 'messages.admin.load', error);
    }

    return null;
  }

  private withAdminReadMark(thread: AdminThread | null): AdminThread | null {
    if (!thread?.hasUnread || this.adminReadMark === null) return thread;

    return { ...thread, hasUnread: false };
  }

  private moderationLoad(trigger: ModerationTrigger): Observable<ModerationState> {
    if (!this.session.isAdmin()) return of({ kind: 'off' });

    const request = this.moderationPage();

    if (trigger === 'sync') {
      return request.pipe(
        catchError((error: unknown) => {
          const failed = this.moderationFailure(error, 'messages.moderation.sync');

          return this.moderation().kind === 'loaded' ? EMPTY : of(failed);
        }),
      );
    }

    return request.pipe(
      catchError((error: unknown) => of(this.moderationFailure(error, 'messages.moderation.load'))),
      startWith<ModerationState>({ kind: 'loading' }),
    );
  }

  private moderationPage(): Observable<ModerationState> {
    return defer(() => {
      const request = ++this.moderationRequests;

      return this.adminApi.threads(1).pipe(
        map((page): ModerationState => {
          this.settleModerationReadMarks(page.items, request);

          return {
            kind: 'loaded',
            page: { ...page, items: this.withModerationReadMarks(page.items) },
            now: new Date(),
          };
        }),
      );
    });
  }

  private settleModerationReadMarks(
    threads: readonly AdminThreadListItem[],
    request: number,
  ): void {
    for (const thread of threads) {
      const markedAfter = this.moderationReadMarks.get(thread.userId);

      if (markedAfter !== undefined && request > markedAfter) {
        this.moderationReadMarks.delete(thread.userId);
      }
    }
  }

  private withModerationReadMarks(threads: readonly AdminThreadListItem[]): AdminThreadListItem[] {
    return threads.map((thread) =>
      thread.hasUnread && this.moderationReadMarks.has(thread.userId)
        ? { ...thread, hasUnread: false }
        : thread,
    );
  }

  private moderationFailure(error: unknown, context: ModerationContext): ModerationState {
    const failure = adminFailure(error);

    if (isReportableAdminFailure(error, failure)) {
      this.reporting.report('api-failure', context, error);
    }

    const traceId = adminFailureTraceId(failure);

    return traceId === null ? { kind: 'error' } : { kind: 'error', traceId };
  }

  private moderationUserLoad(userId: string | null): Observable<ModerationUserState> {
    if (userId === null) return of({ kind: 'none' });

    return this.adminApi.user(userId).pipe(
      map((user): ModerationUserState => ({ kind: 'loaded', user })),
      catchError((error: unknown) => of(this.moderationUserFailure(error))),
      startWith<ModerationUserState>({ kind: 'loading' }),
    );
  }

  private moderationUserFailure(error: unknown): ModerationUserState {
    const failure = adminFailure(error);

    if (failure.kind === 'notFound') return { kind: 'notFound' };

    if (isReportableAdminFailure(error, failure)) {
      this.reporting.report('api-failure', 'messages.moderation.user', error);
    }

    const traceId = adminFailureTraceId(failure);

    return traceId === null ? { kind: 'error' } : { kind: 'error', traceId };
  }

  private loadFailure(error: unknown): { readonly kind: 'error'; readonly traceId?: string } {
    if (isReportableMessageFailure(error, messageFailure(error))) {
      this.reporting.report('api-failure', 'messages.inbox.load', error);
    }

    const traceId = unexpectedTraceId(error);

    return traceId === undefined ? { kind: 'error' } : { kind: 'error', traceId };
  }
}

function selectionOf(params: ParamMap): ThreadSelection | null {
  const sightingId = params.get('sightingId');
  const threadId = params.get('threadId');

  if (!sightingId || !threadId) return null;

  return { sightingId, threadId };
}

function mergeThreads(
  threads: readonly SightingThread[],
  incoming: readonly SightingThread[],
): readonly SightingThread[] {
  const updates = new Map(incoming.map((thread) => [thread.id, thread]));
  const merged = threads.map((thread) => {
    const update = updates.get(thread.id);

    return update
      ? {
          ...thread,
          hasUnread: update.hasUnread,
          lastMessageAt: update.lastMessageAt,
          sightingName: update.sightingName,
          counterpartDisplayName: update.counterpartDisplayName,
          isSightingRemoved: update.isSightingRemoved,
        }
      : thread;
  });

  return [...appendNew(merged, incoming)].sort(byLatestActivity);
}

function byLatestActivity(left: SightingThread, right: SightingThread): number {
  const difference = Date.parse(right.lastMessageAt) - Date.parse(left.lastMessageAt);

  if (difference !== 0) return difference;

  return right.id < left.id ? -1 : right.id > left.id ? 1 : 0;
}

function appendNew(
  threads: readonly SightingThread[],
  incoming: readonly SightingThread[],
): readonly SightingThread[] {
  const known = new Set(threads.map((thread) => thread.id));

  return [...threads, ...incoming.filter((thread) => !known.has(thread.id))];
}
