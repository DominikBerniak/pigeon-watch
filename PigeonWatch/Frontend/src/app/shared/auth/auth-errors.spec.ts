import { HttpErrorResponse } from '@angular/common/http';
import {
  isReportableAuthFailure,
  loginFailure,
  loginFailureResult,
  profileFailure,
  registerFailure,
} from './auth-errors';

describe('auth errors', () => {
  describe('profileFailure', () => {
    function badRequest(...codes: string[]): HttpErrorResponse {
      const errors = Object.fromEntries(codes.map((code) => [code, ['x']]));

      return new HttpErrorResponse({ status: 400, error: { status: 400, errors } });
    }

    it('maps DuplicateDisplayName to the display name field', () => {
      expect(profileFailure(badRequest('DuplicateDisplayName'))).toEqual({
        formError: null,
        fieldErrors: { displayName: 'duplicateDisplayName' },
      });
    });

    it.each(['DisplayNameLength', 'DisplayNameInvalidCharacter'])(
      'maps %s to an invalid display name',
      (code) => {
        expect(profileFailure(badRequest(code))).toEqual({
          formError: null,
          fieldErrors: { displayName: 'invalidDisplayName' },
        });
      },
    );

    it('reports an unknown code as an unexpected form error', () => {
      expect(profileFailure(badRequest('ConcurrencyFailure'))).toEqual({
        formError: 'unexpected',
        fieldErrors: {},
      });
    });

    it.each([
      [429, 'tooManyRequests'],
      [503, 'warmupFailed'],
      [0, 'warmupFailed'],
      [500, 'unexpected'],
    ])('maps status %i to %s', (status, formError) => {
      expect(profileFailure(new HttpErrorResponse({ status }))).toEqual({
        formError,
        fieldErrors: {},
      });
    });

    it('reports a non-HTTP error as unexpected', () => {
      expect(profileFailure(new Error('boom'))).toEqual({
        formError: 'unexpected',
        fieldErrors: {},
      });
    });
  });

  describe('registerFailure', () => {
    function badRequest(...codes: string[]): HttpErrorResponse {
      const errors = Object.fromEntries(codes.map((code) => [code, ['x']]));

      return new HttpErrorResponse({ status: 400, error: { status: 400, errors } });
    }

    it('maps RegistrationFailed to the generic form error and no field error', () => {
      expect(registerFailure(badRequest('RegistrationFailed'))).toEqual({
        formError: 'registrationFailed',
        fieldErrors: {},
      });
    });

    it.each([
      [0, 'registrationUnconfirmed'],
      [503, 'registrationUnconfirmed'],
      [429, 'tooManyRequests'],
      [500, 'unexpected'],
    ])('maps status %i to %s', (status, formError) => {
      expect(registerFailure(new HttpErrorResponse({ status }))).toEqual({
        formError,
        fieldErrors: {},
      });
    });

    it('reports a non-HTTP error as unexpected', () => {
      expect(registerFailure(new Error('boom'))).toEqual({
        formError: 'unexpected',
        fieldErrors: {},
      });
    });
  });

  describe('loginFailure', () => {
    it.each([
      [0, 'warmupFailed'],
      [503, 'warmupFailed'],
      [429, 'tooManyRequests'],
    ])('maps status %i to %s', (status, formError) => {
      expect(loginFailure(new HttpErrorResponse({ status }))).toBe(formError);
    });
  });

  describe('loginFailureResult for a banned account', () => {
    function banned(body: Record<string, unknown>): HttpErrorResponse {
      return new HttpErrorResponse({
        status: 401,
        error: { status: 401, detail: 'Banned', traceId: '00-ban-01', ...body },
      });
    }

    it('carries the end date and the reason of a temporary ban', () => {
      const error = banned({ bannedUntil: '2026-12-24T22:59:59Z', reason: 'Spam in comments' });

      expect(loginFailureResult(error)).toEqual({
        formError: 'banned',
        ban: { bannedUntil: '2026-12-24T22:59:59Z', reason: 'Spam in comments' },
      });
    });

    it('carries a null end date for a permanent ban', () => {
      const error = banned({ bannedUntil: null, reason: 'Abuse' });

      expect(loginFailureResult(error)).toEqual({
        formError: 'banned',
        ban: { bannedUntil: null, reason: 'Abuse' },
      });
    });

    it('is an expected answer that is never reported', () => {
      const error = banned({ bannedUntil: null, reason: 'Abuse' });

      expect(isReportableAuthFailure(error, loginFailureResult(error).formError)).toBe(false);
    });

    it('keeps the generic invalid-credentials answer for a 401 without the Banned detail', () => {
      const error = new HttpErrorResponse({
        status: 401,
        error: { status: 401, detail: 'Failed', reason: 'ignored' },
      });

      expect(loginFailureResult(error)).toEqual({ formError: 'invalidCredentials' });
    });
  });
});
