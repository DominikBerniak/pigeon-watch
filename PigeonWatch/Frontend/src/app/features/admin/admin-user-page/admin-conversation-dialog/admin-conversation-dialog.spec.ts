import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter } from '@angular/router';
import { NEVER, Observable, of } from 'rxjs';
import { ErrorReportingService } from '../../../../core/error-reporting/error-reporting.service';
import { UnreadCountService } from '../../../../core/messages/unread-count.service';
import { AdminApi } from '../../admin-api';
import { AdminMessage, AdminMessagePage } from '../../admin.types';
import { AdminConversationDialog, AdminConversationDialogData } from './admin-conversation-dialog';

@Component({ template: '' })
class AdminUserRouteStub {}

const memberMessage: AdminMessage = {
  id: 'member-message-1',
  text: 'Why was my comment removed?',
  createdAt: new Date().toISOString(),
  isFromAdmin: false,
  isWarning: false,
  acknowledgedAt: null,
};

describe('AdminConversationDialog', () => {
  let messages: ReturnType<
    typeof vi.fn<(userId: string, page: number) => Observable<AdminMessagePage>>
  >;
  let closed: boolean;

  beforeEach(() => {
    messages = vi.fn<(userId: string, page: number) => Observable<AdminMessagePage>>(() =>
      of({ items: [memberMessage], totalCount: 1 }),
    );
    closed = false;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'admin/users/:id', component: AdminUserRouteStub }]),
        {
          provide: AdminApi,
          useValue: {
            messages,
            markRead: (): Observable<void> => of(undefined),
            postMessage: (): Observable<AdminMessage> => NEVER,
          },
        },
        { provide: UnreadCountService, useValue: { refresh: vi.fn() } },
        { provide: ErrorReportingService, useValue: { report: vi.fn() } },
      ],
    });
  });

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    document
      .querySelectorAll('app-admin-conversation-dialog')
      .forEach((dialog) => dialog.remove());
  });

  async function open(canWarn = true): Promise<HTMLElement> {
    TestBed.inject(MatDialog)
      .open<AdminConversationDialog, AdminConversationDialogData>(AdminConversationDialog, {
        data: { userId: 'user-7', displayName: 'Ola', canWarn },
      })
      .afterClosed()
      .subscribe(() => (closed = true));
    await settle();

    return document.querySelector<HTMLElement>('app-admin-conversation-dialog')!;
  }

  async function settle(): Promise<void> {
    const app = TestBed.inject(ApplicationRef);

    await app.whenStable();
    app.tick();
    await app.whenStable();
  }

  it('renders the conversation with the chosen member, expanded', async () => {
    const root = await open();
    const conversation = root.querySelector('app-admin-conversation');

    expect(messages).toHaveBeenCalledExactlyOnceWith('user-7', 1);
    expect(conversation?.classList).toContain('admin-conversation--expanded');
    expect(conversation?.querySelector('h2')?.textContent?.trim()).toBe('Conversation with Ola');
    expect(root.querySelectorAll('li.message-thread__item')).toHaveLength(1);
    expect(root.querySelector('.message-thread__sender')?.textContent?.trim()).toBe('Ola');
    expect(root.querySelector('mat-label')?.textContent?.trim()).toBe('Message to Ola');
  });

  it('offers Send as warning when the data allows it', async () => {
    const root = await open();

    expect(root.querySelector('button.admin-conversation__warn')?.textContent?.trim()).toBe(
      'Send as warning',
    );
  });

  it('offers no warning button when the data does not allow it', async () => {
    const root = await open(false);

    expect(root.querySelector('button.admin-conversation__warn')).toBeNull();
    expect(root.querySelector('button.admin-conversation__send')).not.toBeNull();
  });

  it('closes through the Close button in the header', async () => {
    const root = await open();
    const button = root.querySelector<HTMLButtonElement>('button.message-thread__expand')!;

    expect(button.getAttribute('aria-label')).toBe('Close');
    expect(button.querySelector('.message-thread__close-glyph')).not.toBeNull();

    button.click();
    await vi.waitFor(() => expect(closed).toBe(true));
  });

  it('closes when a link inside it navigates away', async () => {
    await open();

    await TestBed.inject(Router).navigateByUrl('/admin/users/user-7');
    await vi.waitFor(() => expect(closed).toBe(true));
  });
});
