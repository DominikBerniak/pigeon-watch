import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ResourceService } from '../../core/resources/resource.service';
import {
  AdminFailure,
  adminErrorMessage,
  adminFailure,
  adminFailureTraceId,
  isReportableAdminFailure,
} from './admin-errors';

function badRequest(code: string): HttpErrorResponse {
  return new HttpErrorResponse({
    status: 400,
    error: { status: 400, errors: { [code]: ['Rejected.'] } },
  });
}

function failed(status: number, traceId?: string): HttpErrorResponse {
  return new HttpErrorResponse({ status, error: traceId ? { traceId } : null });
}

describe('admin errors', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
  });

  it.each([
    ['CannotModerateAdmin', 'cannotModerateAdmin'],
    ['CannotModerateSelf', 'cannotModerateSelf'],
    ['BanReasonRequired', 'reasonRequired'],
    ['BanEndInPast', 'endInPast'],
    ['MessageTextRequired', 'textRequired'],
  ])('maps a 400 %s to %s and keeps it silent', (code, kind) => {
    const error = badRequest(code);
    const failure = adminFailure(error);

    expect(failure).toEqual({ kind });
    expect(isReportableAdminFailure(error, failure)).toBe(false);
    expect(adminFailureTraceId(failure)).toBeNull();
  });

  it('maps a 404 to notFound and keeps it silent', () => {
    const error = failed(404);
    const failure = adminFailure(error);

    expect(failure).toEqual({ kind: 'notFound' });
    expect(isReportableAdminFailure(error, failure)).toBe(false);
  });

  it('maps a 403 to forbidden with its trace id and reports it', () => {
    const error = failed(403, '00-trace-403');
    const failure = adminFailure(error);

    expect(failure).toEqual({ kind: 'forbidden', traceId: '00-trace-403' });
    expect(isReportableAdminFailure(error, failure)).toBe(true);
    expect(adminFailureTraceId(failure)).toBe('00-trace-403');
  });

  it('maps a 500 to unexpected with its trace id and reports it', () => {
    const error = failed(500, '00-trace-500');
    const failure = adminFailure(error);

    expect(failure).toEqual({ kind: 'unexpected', traceId: '00-trace-500' });
    expect(isReportableAdminFailure(error, failure)).toBe(true);
    expect(adminFailureTraceId(failure)).toBe('00-trace-500');
  });

  it('maps a non-HTTP error to unexpected and reports it', () => {
    const error = new Error('boom');
    const failure = adminFailure(error);

    expect(failure).toEqual({ kind: 'unexpected' });
    expect(isReportableAdminFailure(error, failure)).toBe(true);
  });

  it.each([400, 401, 429])(
    'maps an expected %s without a known code to unexpected and keeps it silent',
    (status) => {
      const error =
        status === 400 ? badRequest('MessageTextTooLong') : failed(status, '00-trace-expected');
      const failure = adminFailure(error);

      expect(failure).toEqual({ kind: 'unexpected' });
      expect(isReportableAdminFailure(error, failure)).toBe(false);
    },
  );

  it.each<[AdminFailure, string]>([
    [{ kind: 'forbidden' }, 'Only an admin can do this.'],
    [{ kind: 'notFound' }, "This user doesn't exist."],
    [{ kind: 'cannotModerateAdmin' }, "Admin accounts can't be messaged, warned or banned."],
    [{ kind: 'cannotModerateSelf' }, "You can't moderate your own account."],
    [{ kind: 'reasonRequired' }, 'Enter a reason.'],
    [{ kind: 'endInPast' }, 'Choose a date after today.'],
    [{ kind: 'textRequired' }, 'Write a message first.'],
    [{ kind: 'unexpected' }, 'Something went wrong. Try again.'],
  ])('shows %o as its own message', (failure, message) => {
    expect(adminErrorMessage(TestBed.inject(ResourceService), failure)).toBe(message);
  });
});
