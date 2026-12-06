import { formatDate } from '@angular/common';
import { inject, LOCALE_ID, Pipe, PipeTransform } from '@angular/core';

export const dateTimeFormat = 'MMM d, y, HH:mm:ss';

const dateTimeFormats: Readonly<Record<string, string>> = {
  pl: 'd MMM y, HH:mm:ss',
};

export function dateTimeFormatFor(locale: string): string {
  const language = locale.split('-')[0].toLowerCase();

  return dateTimeFormats[language] ?? dateTimeFormat;
}

@Pipe({ name: 'dateTime' })
export class DateTimePipe implements PipeTransform {
  private readonly locale = inject(LOCALE_ID);
  private readonly format = dateTimeFormatFor(this.locale);

  transform(value: string | number | Date | null | undefined): string | null {
    if (value === null || value === undefined || value === '') return null;

    return formatDate(value, this.format, this.locale);
  }
}
