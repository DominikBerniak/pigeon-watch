import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import {
  ConfigurationService,
  CurrentUser,
  GeneralConfiguration,
  PendingWarning,
} from '../configuration/configuration.service';
import { ErrorReportingService } from '../error-reporting/error-reporting.service';
import {
  PendingWarningService,
  pendingWarningNavigationThrottleMilliseconds,
} from './pending-warning.service';

const generalUrl = `${environment.apiUrl}/configuration/general`;

const member: CurrentUser = {
  id: 'member-1',
  email: 'bob@example.com',
  displayName: 'Bob',
  roles: [],
};

const warning: PendingWarning = {
  id: 'warning-1',
  text: 'Please keep the comments civil.',
  createdAt: '2026-12-02T10:00:00Z',
};

function general(
  pendingWarning: PendingWarning | null,
  currentUser: CurrentUser = member,
): GeneralConfiguration {
  return { currentUser, pendingWarning };
}

describe('PendingWarningService', () => {
  let service: PendingWarningService;
  let configuration: ConfigurationService;
  let httpMock: HttpTestingController;
  let report: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    report = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ErrorReportingService, useValue: { report } },
      ],
    });
    service = TestBed.inject(PendingWarningService);
    configuration = TestBed.inject(ConfigurationService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
    httpMock.verify();
  });

  function signIn(): void {
    configuration.loadGeneral().subscribe();
    httpMock.expectOne(generalUrl).flush(general(null));
    service.start();
  }

  it('sends nothing on a route change before it is started', () => {
    service.navigated();

    httpMock.expectNone(generalUrl);
  });

  it('does not fetch when started, because sign-in already loaded the general config', () => {
    signIn();

    httpMock.expectNone(generalUrl);
  });

  it('picks up a new warning on the next route change', () => {
    signIn();

    service.navigated();
    const request = httpMock.expectOne(generalUrl);

    expect(request.request.method).toBe('GET');

    request.flush(general(warning));

    expect(configuration.generalConfig()?.pendingWarning).toEqual(warning);
  });

  it('sends nothing on refresh before it is started', () => {
    service.refresh();

    httpMock.expectNone(generalUrl);
  });

  it('picks up a new warning at once on refresh, even inside the route-change window', () => {
    vi.useFakeTimers();
    signIn();

    service.navigated();
    httpMock.expectOne(generalUrl).flush(general(null));

    service.refresh();
    httpMock.expectOne(generalUrl).flush(general(warning));

    expect(configuration.generalConfig()?.pendingWarning).toEqual(warning);
  });

  it('throttles route changes to one leading and one trailing fetch per window', () => {
    vi.useFakeTimers();
    signIn();

    service.navigated();
    httpMock.expectOne(generalUrl).flush(general(null));

    service.navigated();
    service.navigated();
    httpMock.expectNone(generalUrl);

    vi.advanceTimersByTime(pendingWarningNavigationThrottleMilliseconds);
    httpMock.expectOne(generalUrl).flush(general(warning));

    expect(configuration.generalConfig()?.pendingWarning).toEqual(warning);
  });

  it('cancels a pending fetch and stops fetching when stopped', () => {
    signIn();

    service.navigated();
    const pending = httpMock.expectOne(generalUrl);

    service.stop();
    service.navigated();

    expect(pending.cancelled).toBe(true);
    httpMock.expectNone(generalUrl);
  });

  it('never restores a session that was cleared while the fetch was in flight', () => {
    signIn();

    service.navigated();
    const pending = httpMock.expectOne(generalUrl);

    configuration.clearGeneral();
    pending.flush(general(warning));

    expect(configuration.generalConfig()).toBeNull();
  });

  it('does not let an older refresh overwrite a newer load of the general config', () => {
    signIn();

    service.navigated();
    const stale = httpMock.expectOne(generalUrl);

    configuration.loadGeneral().subscribe();
    httpMock.expectOne(generalUrl).flush(general(null));
    stale.flush(general(warning));

    expect(configuration.generalConfig()?.pendingWarning).toBeNull();
  });

  it('ignores an answer that belongs to a different user', () => {
    signIn();

    service.navigated();
    httpMock.expectOne(generalUrl).flush(general(warning, { ...member, id: 'someone-else' }));

    expect(configuration.generalConfig()?.currentUser.id).toBe(member.id);
    expect(configuration.generalConfig()?.pendingWarning).toBeNull();
  });

  it('keeps the current config and reports an unexpected failure', () => {
    vi.useFakeTimers();
    signIn();

    service.navigated();
    httpMock.expectOne(generalUrl).flush(null, { status: 500, statusText: 'Server Error' });

    expect(configuration.generalConfig()?.currentUser.id).toBe(member.id);
    expect(report).toHaveBeenCalledExactlyOnceWith(
      'api-failure',
      'moderation.warning.refresh',
      expect.any(HttpErrorResponse),
    );

    vi.advanceTimersByTime(pendingWarningNavigationThrottleMilliseconds);
    service.navigated();
    httpMock.expectOne(generalUrl).flush(general(warning));

    expect(configuration.generalConfig()?.pendingWarning).toEqual(warning);
  });

  it('does not report an expected status', () => {
    signIn();

    service.navigated();
    httpMock.expectOne(generalUrl).flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(report).not.toHaveBeenCalled();
  });
});
