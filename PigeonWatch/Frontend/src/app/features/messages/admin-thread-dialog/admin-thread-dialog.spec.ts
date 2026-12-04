import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter } from '@angular/router';
import { Observable, of } from 'rxjs';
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
import { AdminThreadDialog } from './admin-thread-dialog';

@Component({ template: '' })
class SightingRouteStub {}

const adminMessage: AdminMessage = {
  id: 'admin-message-1',
  text: 'Hello from the admin.',
  createdAt: new Date().toISOString(),
  isFromAdmin: true,
  isWarning: false,
  acknowledgedAt: null,
};

const general: GeneralConfiguration = {
  currentUser: { id: '1', email: 'jan@example.com', displayName: 'Jan K', roles: [] },
  pendingWarning: null,
};

describe('AdminThreadDialog', () => {
  let messages: ReturnType<typeof vi.fn<(page: number) => Observable<AdminMessagePage>>>;
  let closed: boolean;

  beforeEach(() => {
    messages = vi.fn(() => of({ items: [adminMessage], totalCount: 1 }));
    closed = false;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'sightings/:id', component: SightingRouteStub }]),
        {
          provide: ModerationApi,
          useValue: {
            messages,
            reply: (): Observable<AdminMessage> => of(adminMessage),
            markRead: (): Observable<void> => of(undefined),
            acknowledge: (): Observable<AdminMessage> => of(adminMessage),
          },
        },
        {
          provide: ConfigurationService,
          useValue: {
            clientConfig: signal<ClientConfiguration | null>(null).asReadonly(),
            generalConfig: signal<GeneralConfiguration | null>(general).asReadonly(),
            loadGeneral: (): Observable<GeneralConfiguration> => of(general),
          },
        },
        { provide: UnreadCountService, useValue: { refresh: vi.fn() } },
        { provide: ErrorReportingService, useValue: { report: vi.fn() } },
      ],
    });
  });

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    document.querySelectorAll('app-admin-thread-dialog').forEach((dialog) => dialog.remove());
  });

  async function open(): Promise<HTMLElement> {
    TestBed.inject(MatDialog)
      .open(AdminThreadDialog)
      .afterClosed()
      .subscribe(() => (closed = true));
    await settle();

    return document.querySelector<HTMLElement>('app-admin-thread-dialog')!;
  }

  async function settle(): Promise<void> {
    const app = TestBed.inject(ApplicationRef);

    await app.whenStable();
    app.tick();
    await app.whenStable();
  }

  it('renders the admin conversation', async () => {
    const root = await open();

    expect(messages).toHaveBeenCalledExactlyOnceWith(1);
    expect(root.querySelector('app-admin-thread h2')?.textContent?.trim()).toBe(
      'Conversation with the PigeonWatch admin',
    );
    expect(root.querySelectorAll('li.message-thread__item')).toHaveLength(1);
    expect(root.querySelector('form.message-thread__reply textarea')).not.toBeNull();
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

    await TestBed.inject(Router).navigateByUrl('/sightings/sighting-1');
    await vi.waitFor(() => expect(closed).toBe(true));
  });
});
