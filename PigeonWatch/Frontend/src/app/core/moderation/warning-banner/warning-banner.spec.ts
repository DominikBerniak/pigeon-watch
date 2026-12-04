import { formatDate } from '@angular/common';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';
import {
  ConfigurationService,
  GeneralConfiguration,
  PendingWarning,
} from '../../configuration/configuration.service';
import { ErrorReportingService } from '../../error-reporting/error-reporting.service';
import { AdminMessage, ModerationApi } from '../moderation-api';
import { WarningBanner } from './warning-banner';
import { dateTimeFormat } from '../../../shared/ui/date-time/date-time.pipe';

const user = { id: '1', email: 'jan@example.com', displayName: 'Jan K', roles: [] };

const first: PendingWarning = {
  id: 'warning-1',
  text: 'Please keep the comments civil.\nThis is your first warning.',
  createdAt: '2026-12-01T10:00:00Z',
};

const second: PendingWarning = {
  id: 'warning-2',
  text: 'Second warning.',
  createdAt: '2026-12-01T12:00:00Z',
};

function acknowledged(warning: PendingWarning): AdminMessage {
  return {
    ...warning,
    isFromAdmin: true,
    isWarning: true,
    acknowledgedAt: '2026-12-02T09:00:00Z',
  };
}

describe('WarningBanner', () => {
  let general: ReturnType<typeof signal<GeneralConfiguration | null>>;
  let loadGeneral: ReturnType<typeof vi.fn<() => Observable<GeneralConfiguration>>>;
  let acknowledge: ReturnType<typeof vi.fn<(messageId: string) => Observable<AdminMessage>>>;
  let report: ReturnType<typeof vi.fn>;
  let fixture: ComponentFixture<WarningBanner>;

  beforeEach(() => {
    general = signal<GeneralConfiguration | null>({ currentUser: user, pendingWarning: first });
    loadGeneral = vi.fn(() => {
      const next: GeneralConfiguration = { currentUser: user, pendingWarning: second };

      general.set(next);

      return of(next);
    });
    acknowledge = vi.fn((messageId: string) =>
      of(acknowledged(messageId === first.id ? first : second)),
    );
    report = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ConfigurationService,
          useValue: { generalConfig: general.asReadonly(), loadGeneral },
        },
        { provide: ModerationApi, useValue: { acknowledge } },
        { provide: ErrorReportingService, useValue: { report } },
      ],
    });
  });

  async function render(): Promise<HTMLElement> {
    fixture = TestBed.createComponent(WarningBanner);
    await settle();

    return fixture.nativeElement as HTMLElement;
  }

  async function settle(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function textOf(element: Element | null | undefined): string {
    return element?.textContent?.trim() ?? '';
  }

  async function pressAcknowledge(root: HTMLElement): Promise<void> {
    root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
  }

  it('renders nothing while there is no pending warning', async () => {
    general.set({ currentUser: user, pendingWarning: null });

    const root = await render();

    expect(root.querySelector('app-alert')).toBeNull();
  });

  it('renders nothing while nobody is signed in', async () => {
    general.set(null);

    const root = await render();

    expect(root.querySelector('app-alert')).toBeNull();
  });

  it('shows the pending warning as a warning alert with its title, text, date and actions', async () => {
    const root = await render();
    const alert = root.querySelector('app-alert');
    const date = formatDate(first.createdAt, dateTimeFormat, 'en-US');

    expect(alert?.classList).toContain('alert--warning');
    expect(textOf(alert?.querySelector('.warning-banner__title'))).toBe(
      'Warning from the PigeonWatch admin',
    );
    expect(textOf(alert?.querySelector('.warning-banner__text'))).toBe(first.text);
    expect(alert?.querySelector('.warning-banner__text')?.innerHTML).not.toContain('<br');
    expect(alert?.querySelector('time')?.getAttribute('datetime')).toBe(first.createdAt);
    expect(textOf(alert?.querySelector('time'))).toBe(date);
    expect(
      alert?.querySelector<HTMLAnchorElement>('a.warning-banner__open')?.getAttribute('href'),
    ).toBe('/messages/admin');
    expect(textOf(alert?.querySelector('a.warning-banner__open'))).toBe('Open conversation');
    expect(textOf(alert?.querySelector('app-submit-button button[type="submit"]'))).toBe(
      'I understand',
    );
  });

  it('acknowledges the warning, then reloads the general configuration and shows the next one', async () => {
    const root = await render();

    await pressAcknowledge(root);

    expect(acknowledge).toHaveBeenCalledExactlyOnceWith(first.id);
    expect(loadGeneral).toHaveBeenCalledOnce();
    expect(acknowledge.mock.invocationCallOrder[0]).toBeLessThan(
      loadGeneral.mock.invocationCallOrder[0],
    );
    expect(textOf(root.querySelector('.warning-banner__text'))).toBe(second.text);
    expect(report).not.toHaveBeenCalled();
  });

  it('disappears once the reloaded configuration has no pending warning', async () => {
    loadGeneral.mockImplementation(() => {
      const next: GeneralConfiguration = { currentUser: user, pendingWarning: null };

      general.set(next);

      return of(next);
    });

    const root = await render();

    await pressAcknowledge(root);

    expect(root.querySelector('app-alert')).toBeNull();
  });

  it('shows the button busy while the acknowledgement runs and ignores a second press', async () => {
    const pending = new Subject<AdminMessage>();

    acknowledge.mockReturnValue(pending);

    const root = await render();

    await pressAcknowledge(root);
    await pressAcknowledge(root);

    expect(acknowledge).toHaveBeenCalledOnce();
    expect(root.querySelector('app-submit-button button')?.getAttribute('aria-busy')).toBe('true');
  });

  it('shows an inline error with the reference and reports an unexpected failure', async () => {
    const error = new HttpErrorResponse({ status: 500, error: { traceId: '00-ack-trace-01' } });

    acknowledge.mockReturnValue(throwError(() => error));

    const root = await render();

    await pressAcknowledge(root);

    const alert = root.querySelector('app-alert[role="alert"]');

    expect(alert?.textContent).toContain(
      "We couldn't confirm that you read this warning. Try again.",
    );
    expect(alert?.textContent).toContain('00-ack-trace-01');
    expect(textOf(root.querySelector('.warning-banner__text'))).toBe(first.text);
    expect(loadGeneral).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledExactlyOnceWith(
      'api-failure',
      'moderation.warning.acknowledge',
      error,
    );
    expect(root.querySelector('app-submit-button button')?.hasAttribute('disabled')).toBe(false);
  });

  it('reports a failed reload of the configuration after the acknowledgement', async () => {
    const error = new HttpErrorResponse({ status: 500 });

    loadGeneral.mockReturnValue(throwError(() => error));

    const root = await render();

    await pressAcknowledge(root);

    expect(root.querySelector('app-alert[role="alert"]')).not.toBeNull();
    expect(report).toHaveBeenCalledExactlyOnceWith(
      'api-failure',
      'moderation.warning.acknowledge',
      error,
    );
  });

  it('shows an expected failure without a reference and does not report it', async () => {
    acknowledge.mockReturnValue(
      throwError(
        () => new HttpErrorResponse({ status: 404, error: { traceId: '00-ack-trace-02' } }),
      ),
    );

    const root = await render();

    await pressAcknowledge(root);

    expect(root.querySelector('app-alert[role="alert"]')).not.toBeNull();
    expect(root.textContent).not.toContain('Reference');
    expect(report).not.toHaveBeenCalled();
  });

  it('clears the inline error when the next attempt succeeds', async () => {
    acknowledge.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));

    const root = await render();

    await pressAcknowledge(root);
    await pressAcknowledge(root);

    expect(root.querySelector('app-alert[role="alert"]')).toBeNull();
    expect(textOf(root.querySelector('.warning-banner__text'))).toBe(second.text);
  });
});
