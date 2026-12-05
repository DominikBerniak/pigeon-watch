import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { ErrorReportingService } from '../../../../core/error-reporting/error-reporting.service';
import { UnreadCountService } from '../../../../core/messages/unread-count.service';
import { AdminApi } from '../../admin-api';
import { AdminMessage, AdminMessagePage } from '../../admin.types';
import { AdminConversation } from './admin-conversation';

function messageOf(id: string, minutesAgo: number, overrides: Partial<AdminMessage> = {}): AdminMessage {
  return {
    id,
    text: `Message ${id}`,
    createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
    isFromAdmin: true,
    isWarning: false,
    acknowledgedAt: null,
    ...overrides,
  };
}

const newest = messageOf('m3', 1, { isFromAdmin: false, text: 'Sorry' });
const warning = messageOf('m2', 5, { isWarning: true, acknowledgedAt: '2026-12-02T10:00:00Z' });
const oldest = messageOf('m1', 10);

describe('AdminConversation', () => {
  let messages: ReturnType<
    typeof vi.fn<(userId: string, page: number) => Observable<AdminMessagePage>>
  >;
  let postMessage: ReturnType<
    typeof vi.fn<(userId: string, text: string, isWarning: boolean) => Observable<AdminMessage>>
  >;
  let markRead: ReturnType<typeof vi.fn<(userId: string, seenAt: string) => Observable<void>>>;
  let refresh: ReturnType<typeof vi.fn>;
  let report: ReturnType<typeof vi.fn>;
  let fixture: ComponentFixture<AdminConversation>;
  let warned: number;
  let markedRead: number;

  beforeEach(() => {
    messages = vi.fn<(userId: string, page: number) => Observable<AdminMessagePage>>(() =>
      of({ items: [newest, warning, oldest], totalCount: 3 }),
    );
    postMessage = vi.fn<
      (userId: string, text: string, isWarning: boolean) => Observable<AdminMessage>
    >((_userId, text, isWarning) => of(messageOf('new', 0, { text, isWarning })));
    markRead = vi.fn<(userId: string, seenAt: string) => Observable<void>>(() => of(undefined));
    refresh = vi.fn();
    report = vi.fn();
    warned = 0;
    markedRead = 0;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AdminApi, useValue: { messages, postMessage, markRead } },
        { provide: UnreadCountService, useValue: { refresh } },
        { provide: ErrorReportingService, useValue: { report } },
      ],
    });
  });

  async function open(canWarn = true): Promise<HTMLElement> {
    fixture = TestBed.createComponent(AdminConversation);
    fixture.componentRef.setInput('userId', 'user-7');
    fixture.componentRef.setInput('displayName', 'Ola');
    fixture.componentRef.setInput('canWarn', canWarn);
    fixture.componentInstance.warned.subscribe(() => warned++);
    fixture.componentInstance.markedRead.subscribe(() => markedRead++);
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

  function field(root: HTMLElement): HTMLTextAreaElement {
    return root.querySelector<HTMLTextAreaElement>('textarea')!;
  }

  async function type(root: HTMLElement, value: string): Promise<void> {
    field(root).value = value;
    field(root).dispatchEvent(new Event('input'));
    await settle();
  }

  async function sendWith(root: HTMLElement, value: string): Promise<void> {
    await type(root, value);
    root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
  }

  it('loads the first page and shows the oldest message on top', async () => {
    const root = await open();

    expect(messages).toHaveBeenCalledExactlyOnceWith('user-7', 1);
    expect(items(root).map((item) => item.dataset['messageId'])).toEqual(['m1', 'm2', 'm3']);
  });

  it('puts the admin messages on the right and names each sender', async () => {
    const root = await open();
    const [first, second, third] = items(root);

    expect(first.classList).toContain('message-thread__item--mine');
    expect(third.classList).not.toContain('message-thread__item--mine');
    expect(first.querySelector('.message-thread__sender')?.textContent?.trim()).toBe(
      'PigeonWatch admin',
    );
    expect(third.querySelector('.message-thread__sender')?.textContent?.trim()).toBe('Ola');
    expect(second.classList).toContain('admin-thread__item--warning');
    expect(second.querySelector('.admin-thread__warning-label')?.textContent?.trim()).toBe('Warning');
    expect(second.querySelector('.admin-thread__acknowledged')?.textContent?.trim()).toBe(
      'Acknowledged',
    );
  });

  it('marks the conversation read up to the newest message, tells the host and refreshes the unread count', async () => {
    await open();

    expect(markRead).toHaveBeenCalledExactlyOnceWith('user-7', newest.createdAt);
    expect(markedRead).toBe(1);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('shows the empty state and sends no read marker without messages', async () => {
    messages.mockReturnValue(of({ items: [], totalCount: 0 }));

    const root = await open();

    expect(root.textContent).toContain('No messages yet.');
    expect(markRead).not.toHaveBeenCalled();
    expect(root.querySelector('form')).not.toBeNull();
  });

  it('shows a loading indicator while the first page loads', async () => {
    messages.mockReturnValue(NEVER);

    const root = await open();

    expect(root.querySelector('app-loading-indicator')).not.toBeNull();
    expect(root.querySelector('form')).toBeNull();
  });

  it('sends a plain message, appends it at the bottom and clears the field', async () => {
    const root = await open();

    await sendWith(root, 'Please stop');

    expect(postMessage).toHaveBeenCalledExactlyOnceWith('user-7', 'Please stop', false);
    expect(items(root).at(-1)?.dataset['messageId']).toBe('new');
    expect(field(root).value).toBe('');
    expect(warned).toBe(0);
  });

  it('sends a warning from its own button and tells the page', async () => {
    const root = await open();

    await type(root, 'Last warning');
    root.querySelector<HTMLButtonElement>('button.admin-conversation__warn')!.click();
    await settle();

    expect(postMessage).toHaveBeenCalledExactlyOnceWith('user-7', 'Last warning', true);
    expect(items(root).at(-1)?.classList).toContain('admin-thread__item--warning');
    expect(warned).toBe(1);
  });

  it('offers no warning button when the target cannot be warned', async () => {
    const root = await open(false);

    expect(root.querySelector('button.admin-conversation__warn')).toBeNull();
    expect(root.querySelector('button.admin-conversation__send')).not.toBeNull();
  });

  it('sends nothing while the field is blank', async () => {
    const root = await open();

    await sendWith(root, '   ');

    expect(postMessage).not.toHaveBeenCalled();
    expect(
      root.querySelector('button.admin-conversation__send')?.getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('keeps the text and shows the message when the target is an admin', async () => {
    postMessage.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({ status: 400, error: { errors: { CannotModerateAdmin: ['No'] } } }),
      ),
    );

    const root = await open();

    await sendWith(root, 'Hello');

    expect(root.querySelector('form app-alert')?.textContent?.trim()).toBe(
      "Admin accounts can't be messaged, warned or banned.",
    );
    expect(field(root).value).toBe('Hello');
    expect(report).not.toHaveBeenCalled();
  });

  it('reports an unexpected send failure', async () => {
    const error = new HttpErrorResponse({ status: 500, error: { traceId: '00-send-01' } });

    postMessage.mockReturnValue(throwError(() => error));

    const root = await open();

    await sendWith(root, 'Hello');

    expect(root.querySelector('form app-alert')?.textContent).toContain('00-send-01');
    expect(report).toHaveBeenCalledExactlyOnceWith('api-failure', 'admin.messages.send', error);
  });

  it('reports a failed load and loads again on retry', async () => {
    const error = new HttpErrorResponse({ status: 500 });

    messages.mockReturnValueOnce(throwError(() => error));

    const root = await open();

    expect(report).toHaveBeenCalledExactlyOnceWith('api-failure', 'admin.messages.load', error);

    root.querySelector<HTMLButtonElement>('app-error-retry button')!.click();
    await settle();

    expect(messages).toHaveBeenCalledTimes(2);
    expect(items(root)).toHaveLength(3);
  });

  it('reports a failed read marker without hiding the conversation', async () => {
    const error = new HttpErrorResponse({ status: 500 });

    markRead.mockReturnValue(throwError(() => error));

    const root = await open();

    expect(report).toHaveBeenCalledExactlyOnceWith('api-failure', 'admin.messages.read', error);
    expect(items(root)).toHaveLength(3);
    expect(markedRead).toBe(0);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('loads older messages on request and shows them on top', async () => {
    messages.mockImplementation((_userId, page) =>
      page === 1
        ? of({ items: [newest, warning], totalCount: 3 })
        : of({ items: [oldest], totalCount: 3 }),
    );

    const root = await open();
    const older = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.trim() === 'Show older messages',
    )!;

    older.click();
    await settle();

    expect(messages).toHaveBeenLastCalledWith('user-7', 2);
    expect(items(root).map((item) => item.dataset['messageId'])).toEqual(['m1', 'm2', 'm3']);
  });

  function expandButton(root: HTMLElement): HTMLButtonElement {
    return root.querySelector<HTMLButtonElement>('header button.message-thread__expand')!;
  }

  it('offers full screen beside the plain heading and emits expandToggle on click', async () => {
    const root = await open();
    const button = expandButton(root);
    const emitted = vi.fn();

    fixture.componentInstance.expandToggle.subscribe(emitted);

    expect(root.querySelector('h2')?.textContent?.trim()).toBe('Conversation');
    expect(button.getAttribute('aria-label')).toBe('Open in full screen');
    expect(button.querySelector('.message-thread__maximize-glyph')).not.toBeNull();
    expect(root.classList).not.toContain('admin-conversation--expanded');

    button.click();

    expect(emitted).toHaveBeenCalledOnce();
  });

  it('names the member in the heading, offers Close and marks the host while expanded', async () => {
    fixture = TestBed.createComponent(AdminConversation);
    fixture.componentRef.setInput('userId', 'user-7');
    fixture.componentRef.setInput('displayName', 'Ola');
    fixture.componentRef.setInput('expanded', true);
    await settle();

    const root = fixture.nativeElement as HTMLElement;
    const button = expandButton(root);
    const emitted = vi.fn();

    fixture.componentInstance.expandToggle.subscribe(emitted);

    expect(root.querySelector('h2')?.textContent?.trim()).toBe('Conversation with Ola');
    expect(button.getAttribute('aria-label')).toBe('Close');
    expect(button.querySelector('.message-thread__close-glyph')).not.toBeNull();
    expect(root.classList).toContain('admin-conversation--expanded');

    button.click();

    expect(emitted).toHaveBeenCalledOnce();
  });

  it('labels the section by its own heading and the field by its own hint per instance', async () => {
    const root = await open();
    const heading = root.querySelector('h2')!;
    const hint = root.querySelector('p.message-thread__hint')!;
    const other = TestBed.createComponent(AdminConversation);

    other.componentRef.setInput('userId', 'user-8');
    other.componentRef.setInput('displayName', 'Ewa');
    await other.whenStable();
    other.detectChanges();
    await other.whenStable();

    const otherRoot = other.nativeElement as HTMLElement;

    expect(heading.id).toMatch(/^admin-conversation-title-\d+$/);
    expect(root.querySelector('section')?.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(hint.id).toMatch(/^admin-conversation-hint-\d+$/);
    expect(otherRoot.querySelector('h2')?.id).not.toBe(heading.id);
    expect(otherRoot.querySelector('p.message-thread__hint')?.id).not.toBe(hint.id);
  });

  it('starts over when the user changes', async () => {
    await open();
    fixture.componentRef.setInput('userId', 'user-8');
    await settle();

    expect(messages).toHaveBeenLastCalledWith('user-8', 1);
  });
});
