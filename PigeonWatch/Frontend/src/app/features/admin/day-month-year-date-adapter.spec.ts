import { TestBed } from '@angular/core/testing';
import { DateAdapter, MAT_DATE_FORMATS } from '@angular/material/core';
import {
  DayMonthYearDateAdapter,
  dayMonthYearInput,
  provideDayMonthYearDateAdapter,
} from './day-month-year-date-adapter';

describe('DayMonthYearDateAdapter', () => {
  let adapter: DayMonthYearDateAdapter;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideDayMonthYearDateAdapter()] });
    adapter = TestBed.inject(DateAdapter) as DayMonthYearDateAdapter;
  });

  it('is the date adapter with day/month/year input formats', () => {
    const formats = TestBed.inject(MAT_DATE_FORMATS);

    expect(adapter).toBeInstanceOf(DayMonthYearDateAdapter);
    expect(formats.parse.dateInput).toBe(dayMonthYearInput);
    expect(formats.display.dateInput).toBe(dayMonthYearInput);
  });

  it('reads day/month/year as a local date', () => {
    expect(adapter.parse('19/12/2026', dayMonthYearInput)).toEqual(new Date(2026, 11, 19));
    expect(adapter.parse(' 5/1/2027 ', dayMonthYearInput)).toEqual(new Date(2027, 0, 5));
  });

  it('never reads the month first', () => {
    expect(adapter.parse('12/05/2026', dayMonthYearInput)).toEqual(new Date(2026, 4, 12));
  });

  it('accepts dots and dashes between the parts', () => {
    expect(adapter.parse('19.12.2026', dayMonthYearInput)).toEqual(new Date(2026, 11, 19));
    expect(adapter.parse('19-12-2026', dayMonthYearInput)).toEqual(new Date(2026, 11, 19));
  });

  it('gives null for empty text', () => {
    expect(adapter.parse('', dayMonthYearInput)).toBeNull();
    expect(adapter.parse('   ', dayMonthYearInput)).toBeNull();
  });

  it('marks text that is not a real day as invalid', () => {
    for (const text of ['31/02/2026', '0/12/2026', '19/13/2026', '2026-12-19', '12/19', 'soon']) {
      const parsed = adapter.parse(text, dayMonthYearInput);

      expect(parsed).not.toBeNull();
      expect(adapter.isValid(parsed!)).toBe(false);
    }
  });

  it('writes a date as zero-padded day/month/year', () => {
    expect(adapter.format(new Date(2027, 0, 5), dayMonthYearInput)).toBe('05/01/2027');
    expect(adapter.format(new Date(2026, 11, 19), dayMonthYearInput)).toBe('19/12/2026');
  });

  it('keeps the native formats for the calendar labels', () => {
    expect(adapter.format(new Date(2026, 11, 19), { year: 'numeric' })).toBe('2026');
  });
});
