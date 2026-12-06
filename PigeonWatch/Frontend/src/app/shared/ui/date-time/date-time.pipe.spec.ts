import { registerLocaleData } from '@angular/common';
import localePl from '@angular/common/locales/pl';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DateTimePipe, dateTimeFormat, dateTimeFormatFor } from './date-time.pipe';

describe('DateTimePipe', () => {
  const transform = (value: string | number | Date | null | undefined) =>
    TestBed.runInInjectionContext(() => new DateTimePipe()).transform(value);

  beforeAll(() => {
    registerLocaleData(localePl);
  });

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [{ provide: LOCALE_ID, useValue: 'en-US' }] });
  });

  it('shows the afternoon on a 24-hour clock', () => {
    expect(transform(new Date(2026, 11, 4, 23, 59, 59))).toBe('Dec 4, 2026, 23:59:59');
  });

  it('shows midnight as 00:00:00', () => {
    expect(transform(new Date(2027, 0, 1, 0, 0, 0))).toBe('Jan 1, 2027, 00:00:00');
  });

  it('pads the hour before noon to two digits', () => {
    expect(transform(new Date(2026, 2, 7, 9, 5, 3))).toBe('Mar 7, 2026, 09:05:03');
  });

  it('renders nothing for a missing value', () => {
    expect(transform(null)).toBeNull();
    expect(transform(undefined)).toBeNull();
    expect(transform('')).toBeNull();
  });

  describe('in Polish', () => {
    beforeEach(() => {
      TestBed.configureTestingModule({ providers: [{ provide: LOCALE_ID, useValue: 'pl' }] });
    });

    it('puts the day before the abbreviated Polish month', () => {
      expect(transform(new Date(2026, 11, 5, 14, 3, 0))).toBe('5 gru 2026, 14:03:00');
    });

    it('pads the hour before noon to two digits', () => {
      expect(transform(new Date(2026, 2, 7, 9, 5, 3))).toBe('7 mar 2026, 09:05:03');
    });
  });

  it('chooses the format by the language of the locale', () => {
    expect(dateTimeFormatFor('en')).toBe(dateTimeFormat);
    expect(dateTimeFormatFor('en-US')).toBe(dateTimeFormat);
    expect(dateTimeFormatFor('pl')).toBe('d MMM y, HH:mm:ss');
    expect(dateTimeFormatFor('pl-PL')).toBe('d MMM y, HH:mm:ss');
  });
});
