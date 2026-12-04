import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  Observable,
  Subject,
  Subscription,
  catchError,
  filter,
  finalize,
  map,
  merge,
  of,
  startWith,
  switchMap,
} from 'rxjs';
import { SessionService } from '../../../core/auth/session.service';
import { ErrorReportingService } from '../../../core/error-reporting/error-reporting.service';
import { UnreadCountService } from '../../../core/messages/unread-count.service';
import { ResourceService } from '../../../core/resources/resource.service';
import { TranslatePipe } from '../../../core/resources/translate.pipe';
import {
  Alert,
  DateTimePipe,
  ErrorReference,
  ErrorRetry,
  LoadingIndicator,
  PageCard,
} from '../../../shared/ui';
import { fullScreenChatDialogConfig } from '../../messages/message-thread-dialog/message-thread-dialog';
import { AdminApi } from '../admin-api';
import {
  AdminFailure,
  adminErrorMessage,
  adminFailure,
  adminFailureTraceId,
  isReportableAdminFailure,
} from '../admin-errors';
import { AdminUser, UserBanState } from '../admin.types';
import { UserBadges } from '../user-badges/user-badges';
import {
  AdminConversationDialog,
  AdminConversationDialogData,
} from './admin-conversation-dialog/admin-conversation-dialog';
import { AdminConversation } from './admin-conversation/admin-conversation';
import { BanDialog, BanDialogData } from './ban-dialog/ban-dialog';

type UserState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'notFound' }
  | { readonly kind: 'error'; readonly traceId?: string }
  | { readonly kind: 'loaded'; readonly user: AdminUser };

interface UserLoad {
  readonly userId: string;
  readonly quiet: boolean;
  readonly focus: boolean;
}

@Component({
  selector: 'app-admin-user-page',
  imports: [
    DatePipe,
    DateTimePipe,
    MatButtonModule,
    RouterLink,
    TranslatePipe,
    Alert,
    ErrorReference,
    ErrorRetry,
    LoadingIndicator,
    PageCard,
    AdminConversation,
    UserBadges,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-user-page.html',
  styleUrl: './admin-user-page.scss',
})
export class AdminUserPage {
  private readonly route = inject(ActivatedRoute);
  private readonly adminApi = inject(AdminApi);
  private readonly session = inject(SessionService);
  private readonly resources = inject(ResourceService);
  private readonly reporting = inject(ErrorReportingService);
  private readonly unreadCount = inject(UnreadCountService);
  private readonly dialog = inject(MatDialog);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly reloads = new Subject<UserLoad>();
  private readonly card = viewChild(PageCard);
  private readonly conversation = viewChild(AdminConversation);
  private userId = '';
  private actionRequest: Subscription | null = null;

  protected readonly state = signal<UserState>({ kind: 'loading' });
  protected readonly acting = signal(false);
  protected readonly actionFailure = signal<AdminFailure | null>(null);
  protected readonly user = computed(() => {
    const state = this.state();

    return state.kind === 'loaded' ? state.user : null;
  });
  protected readonly title = computed(
    () => this.user()?.displayName ?? this.resources.translate('admin.users.title'),
  );
  protected readonly isSelf = computed(() => {
    const user = this.user();

    return user !== null && user.id === this.session.currentUser()?.id;
  });
  protected readonly canModerate = computed(() => {
    const user = this.user();

    return user !== null && !this.isSelf() && !user.isAdmin;
  });
  protected readonly activeBan = computed<UserBanState | null>(() => {
    const ban = this.user()?.activeBan ?? null;

    return ban?.isBanned ? ban : null;
  });
  protected readonly canUnban = computed(() => this.activeBan() !== null && !this.isSelf());
  protected readonly errorTraceId = computed(() => {
    const state = this.state();

    return state.kind === 'error' ? (state.traceId ?? null) : null;
  });
  protected readonly actionErrorText = computed(() => {
    const failure = this.actionFailure();

    return failure ? adminErrorMessage(this.resources, failure) : null;
  });
  protected readonly actionErrorTraceId = computed(() =>
    adminFailureTraceId(this.actionFailure()),
  );

  constructor() {
    const arrivals = this.route.paramMap.pipe(
      map((params): UserLoad => ({ userId: params.get('id') ?? '', quiet: false, focus: false })),
    );

    merge(arrivals, this.reloads)
      .pipe(
        switchMap((load) => {
          if (!load.quiet) this.resetActions();

          this.userId = load.userId;

          return this.load(load);
        }),
        takeUntilDestroyed(),
      )
      .subscribe(({ state, focus }) => this.applyState(state, focus));
    this.destroyRef.onDestroy(() => this.actionRequest?.unsubscribe());
  }

  protected retry(): void {
    this.reloads.next({ userId: this.userId, quiet: false, focus: false });
  }

  protected refresh(): void {
    this.reloads.next({ userId: this.userId, quiet: true, focus: false });
    this.conversation()?.reload();
    this.unreadCount.refresh();
  }

  protected refreshCounts(): void {
    this.reloads.next({ userId: this.userId, quiet: true, focus: false });
  }

  protected openConversation(user: AdminUser): void {
    this.dialog
      .open<AdminConversationDialog, AdminConversationDialogData>(AdminConversationDialog, {
        ...fullScreenChatDialogConfig,
        data: { userId: user.id, displayName: user.displayName, canWarn: true },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.conversation()?.reload();
        this.refreshCounts();
      });
  }

  protected openBan(): void {
    const user = this.user();

    if (!user || this.acting()) return;

    this.actionFailure.set(null);
    this.dialog
      .open<BanDialog, BanDialogData, UserBanState>(BanDialog, {
        data: { userId: user.id, displayName: user.displayName },
        width: 'var(--pw-ban-dialog-width)',
        panelClass: 'ban-dialog-panel',
      })
      .afterClosed()
      .pipe(
        filter((state): state is UserBanState => state !== undefined),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.reloadAfterAction());
  }

  protected unban(): void {
    const user = this.user();

    if (!user || this.acting()) return;

    this.actionFailure.set(null);
    this.acting.set(true);
    this.actionRequest = this.adminApi
      .unban(user.id)
      .pipe(finalize(() => this.acting.set(false)))
      .subscribe({
        next: () => this.reloadAfterAction(),
        error: (error: unknown) => {
          const failure = adminFailure(error);

          if (isReportableAdminFailure(error, failure)) {
            this.reporting.report('api-failure', 'admin.unban', error);
          }

          this.actionFailure.set(failure);
        },
      });
  }

  private reloadAfterAction(): void {
    this.reloads.next({ userId: this.userId, quiet: true, focus: true });
  }

  private load(load: UserLoad): Observable<{ state: UserState; focus: boolean }> {
    const request = this.adminApi.user(load.userId).pipe(
      map((user): UserState => ({ kind: 'loaded', user })),
      catchError((error: unknown) => of(this.failureState(error))),
    );
    const states = load.quiet ? request : request.pipe(startWith<UserState>({ kind: 'loading' }));

    return states.pipe(map((state) => ({ state, focus: load.focus })));
  }

  private applyState(state: UserState, focus: boolean): void {
    this.state.set(state);

    if (focus && state.kind !== 'loading') {
      afterNextRender(() => this.card()?.focusHeading(), { injector: this.injector });
    }
  }

  private resetActions(): void {
    this.actionRequest?.unsubscribe();
    this.actionRequest = null;
    this.acting.set(false);
    this.actionFailure.set(null);
  }

  private failureState(error: unknown): UserState {
    const failure = adminFailure(error);

    if (failure.kind === 'notFound') return { kind: 'notFound' };

    if (isReportableAdminFailure(error, failure)) {
      this.reporting.report('api-failure', 'admin.user.load', error);
    }

    const traceId = adminFailureTraceId(failure);

    return traceId === null ? { kind: 'error' } : { kind: 'error', traceId };
  }
}
