import { Injectable, Provider } from '@angular/core';
import {
  DateAdapter,
  MAT_DATE_FORMATS,
  MAT_NATIVE_DATE_FORMATS,
  MatDateFormats,
  NativeDateAdapter,
} from '@angular/material/core';

export const dayMonthYearInput = 'dd/MM/yyyy';

const dayMonthYearPattern = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;

export const dayMonthYearFormats: MatDateFormats = {
  ...MAT_NATIVE_DATE_FORMATS,
  parse: { ...MAT_NATIVE_DATE_FORMATS.parse, dateInput: dayMonthYearInput },
  display: { ...MAT_NATIVE_DATE_FORMATS.display, dateInput: dayMonthYearInput },
};

@Injectable()
export class DayMonthYearDateAdapter extends NativeDateAdapter {
  override parse(value: unknown, parseFormat?: unknown): Date | null {
    if (typeof value !== 'string') return super.parse(value, parseFormat);

    const text = value.trim();

    if (text === '') return null;

    const match = dayMonthYearPattern.exec(text);

    if (!match) return this.invalid();

    const [day, month, year] = match.slice(1).map(Number);
    const date = new Date(year, month - 1, day);

    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
      ? date
      : this.invalid();
  }

  override format(date: Date, displayFormat: object | string): string {
    if (displayFormat !== dayMonthYearInput) return super.format(date, displayFormat as object);

    if (!this.isValid(date)) throw Error('DayMonthYearDateAdapter: Cannot format invalid date.');

    return [
      String(date.getDate()).padStart(2, '0'),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getFullYear()).padStart(4, '0'),
    ].join('/');
  }
}

export function provideDayMonthYearDateAdapter(): Provider[] {
  return [
    { provide: DateAdapter, useClass: DayMonthYearDateAdapter },
    { provide: MAT_DATE_FORMATS, useValue: dayMonthYearFormats },
  ];
}
