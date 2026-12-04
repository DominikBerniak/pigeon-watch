import { formatDate } from '@angular/common';
import { inject, LOCALE_ID, Pipe, PipeTransform } from '@angular/core';

export const dateTimeFormat = 'MMM d, y, HH:mm:ss';

@Pipe({ name: 'dateTime' })
export class DateTimePipe implements PipeTransform {
  private readonly locale = inject(LOCALE_ID);

  transform(value: string | number | Date | null | undefined): string | null {
    if (value === null || value === undefined || value === '') return null;

    return formatDate(value, dateTimeFormat, this.locale);
  }
}
