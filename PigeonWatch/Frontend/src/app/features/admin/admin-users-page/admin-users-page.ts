import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormField, FormRoot, form } from '@angular/forms/signals';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorIntl, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import {
  Observable,
  Subject,
  catchError,
  debounceTime,
  distinctUntilChanged,
  map,
  of,
  skip,
  startWith,
  switchMap,
} from 'rxjs';
import { ErrorReportingService } from '../../../core/error-reporting/error-reporting.service';
import { TranslatePipe } from '../../../core/resources/translate.pipe';
import {
  Alert,
  DateTimePipe,
  ErrorReference,
  ErrorRetry,
  LoadingIndicator,
  PageCard,
  SelectPanelPlacement,
  Tooltip,
  provideFormFieldDefaults,
} from '../../../shared/ui';
import { SightingAge, sightingAge } from '../../sightings/shared/sighting-age';
import { AdminApi } from '../admin-api';
import { AdminFailure, adminFailure, isReportableAdminFailure } from '../admin-errors';
import { AdminPaginatorIntl } from '../admin-paginator-intl';
import {
  AdminThreadListItem,
  AdminUserListItem,
  AdminUserPage,
  adminUserPageSizes,
  defaultAdminUserPageSize,
} from '../admin.types';
import { UserBadges } from '../user-badges/user-badges';

export const adminUserSearchDebounceMilliseconds = 300;

type LoadState<T> =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly traceId?: string }
  | { readonly kind: 'loaded'; readonly items: readonly T[] };

interface ThreadEntry {
  readonly thread: AdminThreadListItem;
  readonly age: SightingAge;
}

interface UserQuery {
  readonly query: string;
  readonly page: number;
  readonly pageSize: number;
}

interface SearchModel {
  query: string;
}

type AdminUsersContext = 'admin.users.search' | 'admin.threads.load';

@Component({
  providers: [provideFormFieldDefaults(), { provide: MatPaginatorIntl, useClass: AdminPaginatorIntl }],
  selector: 'app-admin-users-page',
  imports: [
    DateTimePipe,
    FormField,
    FormRoot,
    MatFormFieldModule,
    MatInputModule,
    MatPaginatorModule,
    MatSelectModule,
    SelectPanelPlacement,
    RouterLink,
    TranslatePipe,
    Alert,
    ErrorReference,
    ErrorRetry,
    LoadingIndicator,
    PageCard,
    Tooltip,
    UserBadges,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-users-page.html',
  styleUrl: './admin-users-page.scss',
})
export class AdminUsersPage {
  private readonly adminApi = inject(AdminApi);
  private readonly reporting = inject(ErrorReportingService);
  private readonly searchModel = signal<SearchModel>({ query: '' });
  private readonly queries = new Subject<UserQuery>();
  private readonly threadLoads = new Subject<void>();
  private requestedQuery = '';

  protected readonly pageSizes = [...adminUserPageSizes];
  protected readonly searchForm = form(this.searchModel);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(defaultAdminUserPageSize);
  protected readonly totalCount = signal(0);
  protected readonly users = signal<LoadState<AdminUserListItem>>({ kind: 'loading' });
  protected readonly threads = signal<LoadState<ThreadEntry>>({ kind: 'loading' });
  protected readonly usersTraceId = computed(() => traceIdOf(this.users()));
  protected readonly threadsTraceId = computed(() => traceIdOf(this.threads()));
  protected readonly pageCount = computed(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize())),
  );
  protected readonly paginatorShown = computed(() => {
    const kind = this.users().kind;

    return this.totalCount() > 0 && kind !== 'error';
  });

  constructor() {
    this.threadLoads
      .pipe(
        startWith(undefined),
        switchMap(() =>
          this.adminApi.threads(1).pipe(
            map((page): LoadState<ThreadEntry> => loadedThreads(page.items, new Date())),
            catchError((error: unknown) =>
              of(this.failureState<ThreadEntry>(error, 'admin.threads.load')),
            ),
            startWith<LoadState<ThreadEntry>>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.threads.set(state));

    this.queries
      .pipe(
        switchMap((query) => this.search(query)),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.users.set(state));

    toObservable(computed(() => this.searchModel().query.trim()))
      .pipe(
        skip(1),
        debounceTime(adminUserSearchDebounceMilliseconds),
        distinctUntilChanged(),
        takeUntilDestroyed(),
      )
      .subscribe((query) => {
        if (query !== this.requestedQuery) this.firstPage();
      });

    this.request();
  }

  protected searchNow(): void {
    this.firstPage();
  }

  protected changePage(event: PageEvent): void {
    this.page.set(event.pageIndex + 1);
    this.request();
  }

  protected changePageSize(pageSize: number): void {
    this.pageSize.set(pageSize);
    this.page.set(1);
    this.request();
  }

  protected retryUsers(): void {
    this.request();
  }

  protected retryThreads(): void {
    this.threadLoads.next();
  }

  private firstPage(): void {
    this.page.set(1);
    this.request();
  }

  private request(): void {
    const query = this.searchModel().query.trim();

    this.requestedQuery = query;
    this.queries.next({ query, page: this.page(), pageSize: this.pageSize() });
  }

  private search(query: UserQuery): Observable<LoadState<AdminUserListItem>> {
    return this.fetch(query, false).pipe(
      catchError((error: unknown) =>
        of(this.failureState<AdminUserListItem>(error, 'admin.users.search')),
      ),
      startWith<LoadState<AdminUserListItem>>({ kind: 'loading' }),
    );
  }

  private fetch(query: UserQuery, recovering: boolean): Observable<LoadState<AdminUserListItem>> {
    return this.adminApi.searchUsers(query.query, query.page, query.pageSize).pipe(
      switchMap((result) => {
        if (isPastEnd(query, result)) {
          const page = recovering ? 1 : Math.ceil(result.totalCount / query.pageSize);

          this.page.set(page);

          return this.fetch({ ...query, page }, true);
        }

        this.totalCount.set(result.totalCount);

        return of<LoadState<AdminUserListItem>>({ kind: 'loaded', items: result.items });
      }),
    );
  }

  private failureState<T>(error: unknown, context: AdminUsersContext): LoadState<T> {
    const failure: AdminFailure = adminFailure(error);

    if (isReportableAdminFailure(error, failure)) {
      this.reporting.report('api-failure', context, error);
    }

    const traceId =
      failure.kind === 'forbidden' || failure.kind === 'unexpected' ? failure.traceId : undefined;

    return traceId === undefined ? { kind: 'error' } : { kind: 'error', traceId };
  }
}

function loadedThreads(
  items: readonly AdminThreadListItem[],
  now: Date,
): LoadState<ThreadEntry> {
  const unreadFirst = [...items].sort(
    (first, second) => Number(second.hasUnread) - Number(first.hasUnread),
  );

  return {
    kind: 'loaded',
    items: unreadFirst.map((thread) => ({ thread, age: sightingAge(thread.lastMessageAt, now) })),
  };
}

function isPastEnd(query: UserQuery, result: AdminUserPage): boolean {
  return result.items.length === 0 && result.totalCount > 0 && query.page > 1;
}

function traceIdOf<T>(state: LoadState<T>): string | null {
  return state.kind === 'error' ? (state.traceId ?? null) : null;
}
