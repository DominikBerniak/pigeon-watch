import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';
import {
  ClientConfiguration,
  ConfigurationService,
  GeneralConfiguration,
} from '../../../core/configuration/configuration.service';
import { ErrorReportingService } from '../../../core/error-reporting/error-reporting.service';
import { UnreadCountService } from '../../../core/messages/unread-count.service';
import {
  AdminMessage,
  AdminMessagePage,
  ModerationApi,
} from '../../../core/moderation/moderation-api';
import { AdminThreadView } from './admin-thread';

const minute = 60_000;

function messageOf(
  id: string,
  minutesAgo: number,
  overrides: Partial<AdminMessage> = {},
): AdminMessage {
  return {
    id,
    text: `Message ${id}`,
    createdAt: new Date(Date.now() - minutesAgo * minute).toISOString(),
    isFromAdmin: true,
    isWarning: false,
    acknowledgedAt: null,
    ...overrides,
  };
}

const reply = messageOf('reply', 2, { isFromAdmin: false, text: 'Understood, sorry.' });
const warning = messageOf('warning', 10, { isWarning: true, text: 'Keep the comments civil.' });
const hello = messageOf('hello', 20, { text: 'Hello from the admin.' });

const general: GeneralConfiguration = {
  currentUser: { id: '1', email: 'jan@example.com', displayName: 'Jan K', roles: [] },
  pendingWarning: { id: warning.id, text: warning.text, createdAt: warning.createdAt },
};

describe('AdminThreadView', () => {
  let messages: ReturnType<typeof vi.fn<(page: number) => Observable<AdminMessagePage>>>;
  let sendReply: ReturnType<typeof vi.fn<(text: string) => Observable<AdminMessage>>>;
  let markRead: ReturnType<typeof vi.fn<(seenAt: string) => Observable<void>>>;
  let acknowledge: ReturnType<typeof vi.fn<(messageId: string) => Observable<AdminMessage>>>;
  let loadGeneral: ReturnType<typeof vi.fn<() => Observable<GeneralConfiguration>>>;
  let report: ReturnType<typeof vi.fn>;
  let refreshCount: ReturnType<typeof vi.fn>;
  let fixture: ComponentFixture<AdminThreadView>;

  beforeEach(() => {
    messages = vi.fn(() => of({ items: [reply, warning, hello], totalCount: 3 }));
    sendReply = vi.fn((text: string) => of(messageOf('new', 0, { text, isFromAdmin: false })));
    markRead = vi.fn(() => of(undefined));
    acknowledge = vi.fn((messageId: string) =>
      of({ ...warning, id: messageId, acknowledgedAt: new Date().toISOString() }),
    );
    loadGeneral = vi.fn(() => of({ ...general, pendingWarning: null }));
    report = vi.fn();
    refreshCount = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ModerationApi,
          useValue: { messages, reply: sendReply, markRead, acknowledge },
        },
        {
          provide: ConfigurationService,
          useValue: {
            clientConfig: signal<ClientConfiguration | null>(null).asReadonly(),
            generalConfig: signal<GeneralConfiguration | null>(general).asReadonly(),
            loadGeneral,
          },
        },
        { provide: ErrorReportingService, useValue: { report } },
        { provide: UnreadCountService, useValue: { refresh: refreshCount } },
      ],
    });
  });

  async function open(): Promise<HTMLElement> {
    fixture = TestBed.createComponent(AdminThreadView);
    await settle();

    return fixture.nativeElement as HTMLElement;
  }

  async function settle(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function items(root: HTMLElement): HTMLElement[] {
    return [...root.querySelectorAll<HTMLElement>('li.message-thread__item')];
  }

  function ids(root: HTMLElement): (string | undefined)[] {
    return items(root).map((element) => element.dataset['messageId']);
  }

  function textOf(element: Element | null | undefined): string {
    return element?.textContent?.trim() ?? '';
  }

  function buttonIn(root: Element, text: string): HTMLButtonElement | null {
    return (
      [...root.querySelectorAll<HTMLButtonElement>('button')].find(
        (candidate) => textOf(candidate) === text,
      ) ?? null
    );
  }

  function field(root: HTMLElement): HTMLTextAreaElement {
    return root.querySelector<HTMLTextAreaElement>('form.message-thread__reply textarea')!;
  }

  async function send(root: HTMLElement, text: string): Promise<void> {
    field(root).value = text;
    field(root).dispatchEvent(new Event('input'));
    root
      .querySelector('form.message-thread__reply')!
      .dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
  }

  it('loads the first page in chat order, oldest at the top, under the admin conversation heading', async () => {
    const root = await open();

    expect(messages).toHaveBeenCalledExactlyOnceWith(1);
    expect(textOf(root.querySelector('h2'))).toBe('Conversation with the PigeonWatch admin');
    expect(root.querySelector('h2')?.getAttribute('tabindex')).toBe('-1');
    expect(ids(root)).toEqual(['hello', 'warning', 'reply']);
  });

  it('puts admin messages on the left labelled PigeonWatch admin and own replies on the right', async () => {
    const root = await open();
    const [admin, , own] = items(root);

    expect(admin.classList).not.toContain('message-thread__item--mine');
    expect(textOf(admin.querySelector('.message-thread__sender'))).toBe('PigeonWatch admin');
    expect(textOf(admin.querySelector('.message-thread__text'))).toBe('Hello from the admin.');
    expect(own.classList).toContain('message-thread__item--mine');
    expect(textOf(own.querySelector('.message-thread__sender'))).toBe('Jan K');
  });

  it('marks the thread read with the newest message time after the first page, then refreshes the unread count', async () => {
    const markedRead = vi.fn();

    fixture = TestBed.createComponent(AdminThreadView);
    fixture.componentInstance.markedRead.subscribe(markedRead);
    await settle();

    expect(markRead).toHaveBeenCalledExactlyOnceWith(reply.createdAt);
    expect(messages.mock.invocationCallOrder[0]).toBeLessThan(markRead.mock.invocationCallOrder[0]);
    expect(refreshCount).toHaveBeenCalledOnce();
    expect(markedRead).toHaveBeenCalledOnce();
  });

  it('keeps the unread count and reports when marking read fails', async () => {
    markRead.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));

    await open();

    expect(refreshCount).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledExactlyOnceWith(
      'api-failure',
      'messages.admin.read',
      expect.any(HttpErrorResponse),
    );
  });

  it('shows a warning in the warning style with its label and an I understand button', async () => {
    const root = await open();
    const item = items(root)[1];

    expect(item.classList).toContain('admin-thread__item--warning');
    expect(textOf(item.querySelector('.admin-thread__warning-label'))).toBe('Warning');
    expect(buttonIn(item, 'I understand')).not.toBeNull();
    expect(item.querySelector('.admin-thread__acknowledged')).toBeNull();
    expect(items(root)[0].classList).not.toContain('admin-thread__item--warning');
  });

  it('shows an acknowledged warning with the Acknowledged marker and no button', async () => {
    messages.mockReturnValue(
      of({
        items: [
          messageOf('done', 5, { isWarning: true, acknowledgedAt: new Date().toISOString() }),
        ],
        totalCount: 1,
      }),
    );

    const root = await open();
    const item = items(root)[0];

    expect(textOf(item.querySelector('.admin-thread__acknowledged'))).toBe('Acknowledged');
    expect(buttonIn(item, 'I understand')).toBeNull();
  });

  it('acknowledges a warning, marks it acknowledged and reloads the general configuration', async () => {
    const root = await open();

    buttonIn(items(root)[1], 'I understand')!.click();
    await settle();

    expect(acknowledge).toHaveBeenCalledExactlyOnceWith('warning');
    expect(loadGeneral).toHaveBeenCalledOnce();
    expect(acknowledge.mock.invocationCallOrder[0]).toBeLessThan(
      loadGeneral.mock.invocationCallOrder[0],
    );
    expect(textOf(items(root)[1].querySelector('.admin-thread__acknowledged'))).toBe(
      'Acknowledged',
    );
    expect(buttonIn(items(root)[1], 'I understand')).toBeNull();
    expect(report).not.toHaveBeenCalled();
  });

  it('keeps the button busy while the acknowledgement runs', async () => {
    acknowledge.mockReturnValue(new Subject<AdminMessage>());

    const root = await open();
    const button = buttonIn(items(root)[1], 'I understand')!;

    button.click();
    await settle();

    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-disabled')).toBe('true');
  });

  it('shows an inline error on the warning and reports when acknowledging fails', async () => {
    acknowledge.mockReturnValue(
      throwError(
        () => new HttpErrorResponse({ status: 500, error: { traceId: '00-admin-ack-01' } }),
      ),
    );

    const root = await open();

    buttonIn(items(root)[1], 'I understand')!.click();
    await settle();

    const error = items(root)[1].querySelector('app-alert[role="alert"]');

    expect(error?.textContent).toContain(
      "We couldn't confirm that you read this warning. Try again.",
    );
    expect(error?.textContent).toContain('00-admin-ack-01');
    expect(buttonIn(items(root)[1], 'I understand')).not.toBeNull();
    expect(loadGeneral).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledExactlyOnceWith(
      'api-failure',
      'messages.admin.acknowledge',
      expect.any(HttpErrorResponse),
    );
  });

  it('reports a failed reload of the general configuration after acknowledging', async () => {
    loadGeneral.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));

    const root = await open();

    buttonIn(items(root)[1], 'I understand')!.click();
    await settle();

    expect(textOf(items(root)[1].querySelector('.admin-thread__acknowledged'))).toBe(
      'Acknowledged',
    );
    expect(report).toHaveBeenCalledExactlyOnceWith(
      'api-failure',
      'moderation.warning.reload',
      expect.any(HttpErrorResponse),
    );
  });

  it('loads older messages above the first page without duplicates', async () => {
    messages.mockImplementation((page) =>
      page === 1
        ? of({ items: [reply, warning], totalCount: 4 })
        : of({ items: [warning, hello, messageOf('oldest', 60)], totalCount: 4 }),
    );

    const root = await open();

    buttonIn(root, 'Show older messages')!.click();
    await settle();

    expect(messages).toHaveBeenLastCalledWith(2);
    expect(ids(root)).toEqual(['oldest', 'hello', 'warning', 'reply']);
    expect(buttonIn(root, 'Show older messages')).toBeNull();
  });

  it('sends a reply, shows it at the bottom and clears the field', async () => {
    const root = await open();

    await send(root, 'I will be more careful.');

    expect(sendReply).toHaveBeenCalledExactlyOnceWith('I will be more careful.');
    expect(ids(root).at(-1)).toBe('new');
    expect(items(root).at(-1)?.classList).toContain('message-thread__item--mine');
    expect(field(root).value).toBe('');
    expect(textOf(root.querySelector('form.message-thread__reply mat-label'))).toBe(
      'Reply to the PigeonWatch admin',
    );
  });

  it('does not send a blank reply', async () => {
    const root = await open();

    await send(root, '   ');

    expect(sendReply).not.toHaveBeenCalled();
  });

  it('shows an unexpected send failure with its reference and reports it', async () => {
    sendReply.mockReturnValue(
      throwError(
        () => new HttpErrorResponse({ status: 500, error: { traceId: '00-admin-send-01' } }),
      ),
    );

    const root = await open();

    await send(root, 'Hello?');

    const alert = root.querySelector('form.message-thread__reply app-alert');

    expect(alert?.textContent).toContain("We couldn't send your reply. Try again.");
    expect(alert?.textContent).toContain('00-admin-send-01');
    expect(field(root).value).toBe('Hello?');
    expect(report).toHaveBeenCalledExactlyOnceWith(
      'api-failure',
      'messages.admin.send',
      expect.any(HttpErrorResponse),
    );
  });

  it('shows a missing conversation on send without reporting it', async () => {
    sendReply.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));

    const root = await open();

    await send(root, 'Hello?');

    expect(textOf(root.querySelector('form.message-thread__reply app-alert'))).toBe(
      'This conversation is not available. Reload the page.',
    );
    expect(report).not.toHaveBeenCalled();
  });

  it('shows the empty text and no reply box when the member has no admin conversation', async () => {
    messages.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));

    const root = await open();

    expect(textOf(root.querySelector('p.pw-text-muted'))).toBe(
      'No messages from the PigeonWatch admin yet.',
    );
    expect(root.querySelector('form.message-thread__reply')).toBeNull();
    expect(root.querySelector('app-error-retry')).toBeNull();
    expect(markRead).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });

  it('shows a load error with its reference, reports it and loads again on retry', async () => {
    messages.mockReturnValueOnce(
      throwError(
        () => new HttpErrorResponse({ status: 500, error: { traceId: '00-admin-load-01' } }),
      ),
    );

    const root = await open();
    const alert = root.querySelector('app-error-retry app-alert');

    expect(alert?.textContent).toContain(
      "We couldn't load the conversation with the PigeonWatch admin. Try again.",
    );
    expect(alert?.textContent).toContain('00-admin-load-01');
    expect(report).toHaveBeenCalledExactlyOnceWith(
      'api-failure',
      'messages.admin.messages',
      expect.any(HttpErrorResponse),
    );

    buttonIn(root, 'Try again')!.click();
    await settle();

    expect(messages).toHaveBeenCalledTimes(2);
    expect(ids(root)).toEqual(['hello', 'warning', 'reply']);
  });

  it('reloads from the first page on demand', async () => {
    const root = await open();

    fixture.componentInstance.reload();
    await settle();

    expect(messages).toHaveBeenCalledTimes(2);
    expect(messages).toHaveBeenLastCalledWith(1);
    expect(ids(root)).toEqual(['hello', 'warning', 'reply']);
  });

  it('moves focus to its heading on request and takes none on load', async () => {
    const root = await open();

    expect(root.contains(document.activeElement)).toBe(false);

    fixture.componentInstance.focusHeading();

    expect(document.activeElement).toBe(root.querySelector('h2'));
  });

  function expandButton(root: HTMLElement): HTMLButtonElement {
    return root.querySelector<HTMLButtonElement>('header button.message-thread__expand')!;
  }

  it('offers full screen beside the heading and emits expandToggle on click', async () => {
    const root = await open();
    const button = expandButton(root);
    const emitted = vi.fn();

    fixture.componentInstance.expandToggle.subscribe(emitted);

    expect(button.getAttribute('aria-label')).toBe('Open in full screen');
    expect(button.querySelector('.message-thread__maximize-glyph')).not.toBeNull();
    expect(
      root.querySelector('h2')!.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    button.click();

    expect(emitted).toHaveBeenCalledOnce();
  });

  it('offers Close while expanded and emits expandToggle on click', async () => {
    fixture = TestBed.createComponent(AdminThreadView);
    fixture.componentRef.setInput('expanded', true);
    await settle();

    const root = fixture.nativeElement as HTMLElement;
    const button = expandButton(root);
    const emitted = vi.fn();

    fixture.componentInstance.expandToggle.subscribe(emitted);

    expect(button.getAttribute('aria-label')).toBe('Close');
    expect(button.querySelector('.message-thread__close-glyph')).not.toBeNull();

    button.click();

    expect(emitted).toHaveBeenCalledOnce();
  });
});
