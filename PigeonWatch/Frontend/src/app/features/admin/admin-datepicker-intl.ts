import { Injectable, effect, inject } from '@angular/core';
import { MatDatepickerIntl } from '@angular/material/datepicker';
import { ResourceService } from '../../core/resources/resource.service';

@Injectable()
export class AdminDatepickerIntl extends MatDatepickerIntl {
  private readonly resources = inject(ResourceService);

  constructor() {
    super();
    this.applyLabels();
    effect(() => {
      this.applyLabels();
      this.changes.next();
    });
  }

  private applyLabels(): void {
    this.calendarLabel = this.resources.translate('common.datepicker.calendar');
    this.openCalendarLabel = this.resources.translate('common.datepicker.openCalendar');
    this.closeCalendarLabel = this.resources.translate('common.datepicker.closeCalendar');
    this.prevMonthLabel = this.resources.translate('common.datepicker.previousMonth');
    this.nextMonthLabel = this.resources.translate('common.datepicker.nextMonth');
    this.prevYearLabel = this.resources.translate('common.datepicker.previousYear');
    this.nextYearLabel = this.resources.translate('common.datepicker.nextYear');
    this.prevMultiYearLabel = this.resources.translate('common.datepicker.previousYears');
    this.nextMultiYearLabel = this.resources.translate('common.datepicker.nextYears');
    this.switchToMonthViewLabel = this.resources.translate('common.datepicker.chooseDate');
    this.switchToMultiYearViewLabel = this.resources.translate(
      'common.datepicker.chooseMonthAndYear',
    );
  }
}
