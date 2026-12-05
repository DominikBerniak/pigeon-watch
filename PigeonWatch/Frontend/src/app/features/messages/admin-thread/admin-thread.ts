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
import { ConfigurationService } from '../../../core/configuration/configuration.service';
import { ErrorReportingService } from '../../../core/error-reporting/error-reporting.service';
import { UnreadCountService } from '../../../core/messages/unread-count.service';
import {
  AdminMessage,
  AdminMessagePage,
  ModerationApi,
} from '../../../core/moderation/moderation-api';
import { ResourceService } from '../../../core/resources/resource.service';
import { TranslatePipe } from '../../../core/resources/translate.pipe';
import { unexpectedTraceId } from '../../../shared/http/problem-details';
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
} from '../../../shared/ui';
import {
  MessageFailure,
  isReportableMessageFailure,
  messageFailure,
  messageFailureTraceId,
} from '../../sightings/message-errors';
import { SightingAge, sightingAge } from '../../sightings/shared/sighting-age';
import { fallbackMessageRules } from '../../sightings/sighting.types';
import { ChatExpandButton } from '../chat-expand-button/chat-expand-button';

interface MessageText {
  text: string;
}

type LoadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'none' }
  | { readonly kind: 'error'; readonly traceId?: string }
  | { readonly kind: 'loaded' };

type OlderState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly traceId?: string };

interface AcknowledgeFailure {
  readonly messageId: string;
  readonly traceId: string | null;
}

interface AdminEntry {
  readonly message: AdminMessage;
  readonly age: SightingAge;
  readonly mine: boolean;
}

type AdminThreadContext =
  | 'messages.admin.messages'
  | 'messages.admin.send'
  | 'messages.admin.read'
  | 'messages.admin.acknowledge'
  | 'moderation.warning.reload';

let nextTitleId = 0;

@Component({
  providers: [provideFormFieldDefaults()],
  selector: 'app-admin-thread',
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
  templateUrl: './admin-thread.html',
  styleUrls: ['../message-thread/message-thread.scss', './admin-thread.scss'],
})
export class AdminThreadView {
  private readonly moderationApi = inject(ModerationApi);
  private readonly configuration = inject(ConfigurationService);
  private readonly resources = inject(ResourceService);
  private readonly reporting = inject(ErrorReportingService);
  private readonly unreadCount = inject(UnreadCountService);
  private readonly submitState = inject(FormSubmitState);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly loads = signal(0);
  private readonly replyModel = signal<MessageText>({ text: '' });
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');
  private loadedPages = 0;
  private olderRequest: Subscription | null = null;
  private readRequest: Subscription | null = null;
  private sendRequest: Subscription | null = null;
  private acknowledgeRequest: Subscription | null = null;

  readonly expanded = input(false);
  readonly expandToggle = output<void>();
  readonly markedRead = output<void>();

  private readonly instanceId = nextTitleId++;
  protected readonly titleId = `admin-thread-title-${this.instanceId}`;
  protected readonly hintId = `admin-thread-hint-${this.instanceId}`;

  protected readonly rules = computed(
    () => this.configuration.clientConfig()?.messageRules ?? fallbackMessageRules,
  );
  protected readonly ownName = computed(
    () => this.configuration.generalConfig()?.currentUser.displayName ?? '',
  );
  protected readonly state = signal<LoadState>({ kind: 'loading' });
  protected readonly items = signal<readonly AdminMessage[]>([]);
  protected readonly totalCount = signal(0);
  protected readonly now = signal(new Date());
  protected readonly older = signal<OlderState>({ kind: 'idle' });
  protected readonly sending = signal(false);
  protected readonly sendFailure = signal<MessageFailure | null>(null);
  protected readonly acknowledging = signal<string | null>(null);
  protected readonly acknowledgeFailure = signal<AcknowledgeFailure | null>(null);
  protected readonly replyForm = form(this.replyModel, (path) => {
    maxLength(path.text, () => this.rules().textMaxLength);
  });
  protected readonly blank = computed(() => isBlank(this.replyModel().text));
  protected readonly textMessages = computed(() => ({
    maxLength: this.resources.translate(
      'sighting.messages.validation.maxLength',
      this.rules().textMaxLength,
    ),
  }));
  protected readonly entries = computed<readonly AdminEntry[]>(() => {
    const now = this.now();

    return this.items()
      .map((message) => ({
        message,
        age: sightingAge(message.createdAt, now),
        mine: !message.isFromAdmin,
      }))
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

    return failure ? this.sendErrorMessage(failure) : null;
  });
  protected readonly sendErrorTraceId = computed(() => messageFailureTraceId(this.sendFailure()));

  constructor() {
    toObservable(this.loads)
      .pipe(
        tap(() => this.resetThread()),
        switchMap(() =>
          this.moderationApi.messages(1).pipe(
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
      this.acknowledgeRequest?.unsubscribe();
    });
  }

  focusHeading(): void {
    this.heading()?.nativeElement.focus();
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
    this.send();
  }

  protected send(): void {
    if (this.sending() || isBlank(this.replyModel().text)) return;

    this.submitState.markSubmitted();
    this.sendFailure.set(null);

    if (this.replyForm().invalid()) return;

    this.sending.set(true);
    this.sendRequest = this.moderationApi
      .reply(this.replyModel().text)
      .pipe(finalize(() => this.sending.set(false)))
      .subscribe({
        next: (message) => {
          this.items.update((items) => [
            message,
            ...items.filter((item) => item.id !== message.id),
          ]);
          this.totalCount.update((count) => count + 1);
          this.now.set(new Date());
          this.scrollToNewest();
          this.replyModel.set({ text: '' });
          this.replyForm().reset();
          this.submitState.reset();
        },
        error: (error: unknown) =>
          this.sendFailure.set(this.failureOf(error, 'messages.admin.send')),
      });
  }

  protected acknowledge(messageId: string): void {
    if (this.acknowledging() !== null) return;

    this.acknowledging.set(messageId);
    this.acknowledgeFailure.set(null);
    this.acknowledgeRequest = this.moderationApi
      .acknowledge(messageId)
      .pipe(finalize(() => this.acknowledging.set(null)))
      .subscribe({
        next: (updated) => {
          this.items.update((items) =>
            items.map((item) => (item.id === updated.id ? updated : item)),
          );
          this.reloadGeneral();
        },
        error: (error: unknown) => {
          const failure = this.failureOf(error, 'messages.admin.acknowledge');

          this.acknowledgeFailure.set({ messageId, traceId: messageFailureTraceId(failure) });
        },
      });
  }

  protected showOlder(): void {
    if (this.older().kind === 'loading') return;

    const page = this.loadedPages + 1;

    this.older.set({ kind: 'loading' });
    this.olderRequest = this.moderationApi.messages(page).subscribe({
      next: (result) => {
        this.keepScrollPosition();
        this.loadedPages = page;
        this.items.update((items) => appendNew(items, result.items));
        this.totalCount.set(result.totalCount);
        this.older.set({ kind: 'idle' });
      },
      error: (error: unknown) => {
        this.failureOf(error, 'messages.admin.messages');

        const traceId = unexpectedTraceId(error);

        this.older.set(traceId === undefined ? { kind: 'error' } : { kind: 'error', traceId });
      },
    });
  }

  private reloadGeneral(): void {
    this.configuration
      .loadGeneral()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: (error: unknown) => this.failureOf(error, 'moderation.warning.reload'),
      });
  }

  private resetThread(): void {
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
    this.acknowledgeFailure.set(null);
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

    this.readRequest = this.moderationApi.markRead(newest.createdAt).subscribe({
      next: () => {
        this.markedRead.emit();
        this.unreadCount.refresh();
      },
      error: (error: unknown) => this.failureOf(error, 'messages.admin.read'),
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
    const failure = this.failureOf(error, 'messages.admin.messages');

    if (failure.kind === 'notFound') return { kind: 'none' };

    const traceId = unexpectedTraceId(error);

    return traceId === undefined ? { kind: 'error' } : { kind: 'error', traceId };
  }

  private sendErrorMessage(failure: MessageFailure): string {
    switch (failure.kind) {
      case 'notFound':
        return this.resources.translate('messages.admin.errors.notFound');
      case 'textRequired':
        return this.resources.translate('sighting.messages.validation.required');
      default:
        return this.resources.translate('messages.admin.errors.send');
    }
  }

  private failureOf(error: unknown, context: AdminThreadContext): MessageFailure {
    const failure = messageFailure(error);

    if (isReportableMessageFailure(error, failure)) {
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
