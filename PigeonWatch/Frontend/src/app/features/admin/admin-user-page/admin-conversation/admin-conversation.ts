import { TextFieldModule } from '@angular/cdk/text-field';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormField, FormRoot, form, maxLength } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Subscription, catchError, finalize, map, of, switchMap, tap } from 'rxjs';
import { ErrorReportingService } from '../../../../core/error-reporting/error-reporting.service';
import { UnreadCountService } from '../../../../core/messages/unread-count.service';
import { ResourceService } from '../../../../core/resources/resource.service';
import { TranslatePipe } from '../../../../core/resources/translate.pipe';
import {
  Alert,
  DateTimePipe,
  ErrorReference,
  ErrorRetry,
  FieldErrors,
  FormSubmitState,
  LoadingIndicator,
  Tooltip,
  provideFormFieldDefaults,
} from '../../../../shared/ui';
import { SightingAge, sightingAge } from '../../../sightings/shared/sighting-age';
import { ChatExpandButton } from '../../../messages/chat-expand-button/chat-expand-button';
import { AdminApi } from '../../admin-api';
import {
  AdminFailure,
  adminErrorMessage,
  adminFailure,
  adminFailureTraceId,
  isReportableAdminFailure,
} from '../../admin-errors';
import { AdminMessage, AdminMessagePage, adminMessageMaxLength } from '../../admin.types';

interface MessageText {
  text: string;
}

type LoadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly traceId?: string }
  | { readonly kind: 'loaded' };

type OlderState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly traceId?: string };

interface ConversationEntry {
  readonly message: AdminMessage;
  readonly age: SightingAge;
}

type AdminConversationContext = 'admin.messages.load' | 'admin.messages.send' | 'admin.messages.read';

let nextConversationId = 0;

@Component({
  providers: [provideFormFieldDefaults()],
  selector: 'app-admin-conversation',
  host: { '[class.admin-conversation--expanded]': 'expanded()' },
  imports: [
    DateTimePipe,
    FormField,
    FormRoot,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TextFieldModule,
    TranslatePipe,
    Alert,
    ChatExpandButton,
    ErrorReference,
    ErrorRetry,
    FieldErrors,
    LoadingIndicator,
    Tooltip,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-conversation.html',
  styleUrls: [
    '../../../messages/message-thread/message-thread.scss',
    '../../../messages/admin-thread/admin-thread.scss',
    './admin-conversation.scss',
  ],
})
export class AdminConversation {
  private readonly adminApi = inject(AdminApi);
  private readonly resources = inject(ResourceService);
  private readonly reporting = inject(ErrorReportingService);
  private readonly unreadCount = inject(UnreadCountService);
  private readonly submitState = inject(FormSubmitState);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly loads = signal(0);
  private readonly composeModel = signal<MessageText>({ text: '' });
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');
  private loadedPages = 0;
  private olderRequest: Subscription | null = null;
  private readRequest: Subscription | null = null;
  private sendRequest: Subscription | null = null;

  readonly userId = input.required<string>();
  readonly displayName = input.required<string>();
  readonly canWarn = input(false);
  readonly expanded = input(false);
  readonly expandToggle = output<void>();
  readonly warned = output<void>();
  readonly markedRead = output<void>();

  private readonly instanceId = nextConversationId++;
  protected readonly titleId = `admin-conversation-title-${this.instanceId}`;
  protected readonly hintId = `admin-conversation-hint-${this.instanceId}`;

  protected readonly maxLength = adminMessageMaxLength;
  protected readonly state = signal<LoadState>({ kind: 'loading' });
  protected readonly items = signal<readonly AdminMessage[]>([]);
  protected readonly totalCount = signal(0);
  protected readonly now = signal(new Date());
  protected readonly older = signal<OlderState>({ kind: 'idle' });
  protected readonly sending = signal(false);
  protected readonly sendFailure = signal<AdminFailure | null>(null);
  protected readonly composeForm = form(this.composeModel, (path) => {
    maxLength(path.text, adminMessageMaxLength);
  });
  protected readonly blank = computed(() => isBlank(this.composeModel().text));
  protected readonly textMessages = computed(() => ({
    maxLength: this.resources.translate(
      'sighting.messages.validation.maxLength',
      adminMessageMaxLength,
    ),
  }));
  protected readonly entries = computed<readonly ConversationEntry[]>(() => {
    const now = this.now();

    return this.items()
      .map((message) => ({ message, age: sightingAge(message.createdAt, now) }))
      .reverse();
  });
  protected readonly hasOlder = computed(() => this.items().length < this.totalCount());
  protected readonly loadErrorTraceId = computed(() => {
    const state = this.state();

    return state.kind === 'error' ? (state.traceId ?? null) : null;
  });
  protected readonly olderErrorTraceId = computed(() => {
    const older = this.older();

    return older.kind === 'error' ? (older.traceId ?? null) : null;
  });
  protected readonly sendErrorText = computed(() => {
    const failure = this.sendFailure();

    return failure ? adminErrorMessage(this.resources, failure) : null;
  });
  protected readonly sendErrorTraceId = computed(() => adminFailureTraceId(this.sendFailure()));

  constructor() {
    toObservable(computed(() => ({ userId: this.userId(), load: this.loads() })))
      .pipe(
        tap(() => this.resetConversation()),
        switchMap(({ userId }) =>
          this.adminApi.messages(userId, 1).pipe(
            map((page): AdminMessagePage | LoadState => page),
            catchError((error: unknown) => of(this.loadFailure(error))),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((result) => {
        if ('items' in result) {
          this.applyFirstPage(result);
          this.markRead();

          return;
        }

        this.state.set(result);
      });
    this.destroyRef.onDestroy(() => {
      this.olderRequest?.unsubscribe();
      this.readRequest?.unsubscribe();
      this.sendRequest?.unsubscribe();
    });
  }

  reload(): void {
    this.loads.update((count) => count + 1);
  }

  protected retry(): void {
    this.reload();
  }

  protected sendOnEnter(event: Event): void {
    const key = event as KeyboardEvent;

    if (key.shiftKey || key.isComposing) return;

    key.preventDefault();
    this.send(false);
  }

  protected send(isWarning: boolean): void {
    if (this.sending() || isBlank(this.composeModel().text)) return;

    this.submitState.markSubmitted();
    this.sendFailure.set(null);

    if (this.composeForm().invalid()) return;

    this.sending.set(true);
    this.sendRequest = this.adminApi
      .postMessage(this.userId(), this.composeModel().text, isWarning)
      .pipe(finalize(() => this.sending.set(false)))
      .subscribe({
        next: (message) => {
          this.items.update((items) => [
            message,
            ...items.filter((item) => item.id !== message.id),
          ]);
          this.totalCount.update((count) => count + 1);
          this.now.set(new Date());
          this.state.set({ kind: 'loaded' });
          this.scrollToNewest();
          this.composeModel.set({ text: '' });
          this.composeForm().reset();
          this.submitState.reset();

          if (isWarning) this.warned.emit();
        },
        error: (error: unknown) =>
          this.sendFailure.set(this.failureOf(error, 'admin.messages.send')),
      });
  }

  protected showOlder(): void {
    if (this.older().kind === 'loading') return;

    const page = this.loadedPages + 1;

    this.older.set({ kind: 'loading' });
    this.olderRequest = this.adminApi.messages(this.userId(), page).subscribe({
      next: (result) => {
        this.keepScrollPosition();
        this.loadedPages = page;
        this.items.update((items) => appendNew(items, result.items));
        this.totalCount.set(result.totalCount);
        this.older.set({ kind: 'idle' });
      },
      error: (error: unknown) => {
        const failure = this.failureOf(error, 'admin.messages.load');
        const traceId = adminFailureTraceId(failure);

        this.older.set(traceId === null ? { kind: 'error' } : { kind: 'error', traceId });
      },
    });
  }

  private resetConversation(): void {
    this.olderRequest?.unsubscribe();
    this.olderRequest = null;
    this.readRequest?.unsubscribe();
    this.readRequest = null;
    this.loadedPages = 0;
    this.state.set({ kind: 'loading' });
    this.items.set([]);
    this.totalCount.set(0);
    this.older.set({ kind: 'idle' });
    this.sendFailure.set(null);
  }

  private applyFirstPage(page: AdminMessagePage): void {
    this.loadedPages = 1;
    this.now.set(new Date());
    this.items.set(appendNew([], page.items));
    this.totalCount.set(page.totalCount);
    this.state.set({ kind: 'loaded' });
    this.scrollToNewest();
  }

  private markRead(): void {
    const newest = this.items()[0];

    if (!newest) return;

    this.readRequest = this.adminApi.markRead(this.userId(), newest.createdAt).subscribe({
      next: () => {
        this.markedRead.emit();
        this.unreadCount.refresh();
      },
      error: (error: unknown) => this.failureOf(error, 'admin.messages.read'),
    });
  }

  private scrollToNewest(): void {
    afterNextRender(
      {
        write: () => {
          const list = this.list()?.nativeElement;

          if (list) list.scrollTop = list.scrollHeight;
        },
      },
      { injector: this.injector },
    );
  }

  private keepScrollPosition(): void {
    const list = this.list()?.nativeElement;

    if (!list) return;

    const fromBottom = list.scrollHeight - list.scrollTop;

    afterNextRender(
      {
        write: () => {
          list.scrollTop = list.scrollHeight - fromBottom;
        },
      },
      { injector: this.injector },
    );
  }

  private loadFailure(error: unknown): LoadState {
    const failure = this.failureOf(error, 'admin.messages.load');
    const traceId = adminFailureTraceId(failure);

    return traceId === null ? { kind: 'error' } : { kind: 'error', traceId };
  }

  private failureOf(error: unknown, context: AdminConversationContext): AdminFailure {
    const failure = adminFailure(error);

    if (isReportableAdminFailure(error, failure)) {
      this.reporting.report('api-failure', context, error);
    }

    return failure;
  }
}

function isBlank(value: string): boolean {
  return value.trim() === '';
}

function appendNew(
  items: readonly AdminMessage[],
  incoming: readonly AdminMessage[],
): readonly AdminMessage[] {
  const known = new Set(items.map((item) => item.id));

  return [...items, ...incoming.filter((item) => !known.has(item.id))];
}
