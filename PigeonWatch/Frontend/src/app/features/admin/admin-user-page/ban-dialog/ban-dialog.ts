import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormField,
  FormRoot,
  disabled,
  form,
  maxLength,
  required,
  requiredError,
  validate,
} from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import {
  MatDatepicker,
  MatDatepickerIntl,
  MatDatepickerModule,
} from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { finalize } from 'rxjs';
import { ErrorReportingService } from '../../../../core/error-reporting/error-reporting.service';
import { ResourceService } from '../../../../core/resources/resource.service';
import { TranslatePipe } from '../../../../core/resources/translate.pipe';
import {
  Alert,
  ErrorReference,
  FieldErrors,
  FormActions,
  FormSubmitState,
  SubmitButton,
  provideFormFieldDefaults,
} from '../../../../shared/ui';
import { AdminApi } from '../../admin-api';
import {
  AdminFailure,
  adminErrorMessage,
  adminFailure,
  adminFailureTraceId,
  isReportableAdminFailure,
} from '../../admin-errors';
import { AdminDatepickerIntl } from '../../admin-datepicker-intl';
import { provideDayMonthYearDateAdapter } from '../../day-month-year-date-adapter';
import { BanRequest, UserBanState, banReasonMaxLength } from '../../admin.types';
import { endOfLocalDayInstant, tomorrowStart } from './ban-end';

export interface BanDialogData {
  readonly userId: string;
  readonly displayName: string;
}

interface BanModel {
  endDate: Date | null;
  permanent: boolean;
  reason: string;
}

@Component({
  providers: [
    provideFormFieldDefaults(),
    provideDayMonthYearDateAdapter(),
    { provide: MatDatepickerIntl, useClass: AdminDatepickerIntl },
  ],
  selector: 'app-ban-dialog',
  imports: [
    FormField,
    FormRoot,
    MatButtonModule,
    MatCheckboxModule,
    MatDatepickerModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    TranslatePipe,
    Alert,
    ErrorReference,
    FieldErrors,
    FormActions,
    SubmitButton,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ban-dialog.html',
  styleUrl: './ban-dialog.scss',
})
export class BanDialog {
  private readonly adminApi = inject(AdminApi);
  private readonly resources = inject(ResourceService);
  private readonly reporting = inject(ErrorReportingService);
  private readonly submitState = inject(FormSubmitState);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogRef = inject<MatDialogRef<BanDialog, UserBanState>>(MatDialogRef);
  private readonly model = signal<BanModel>({ endDate: null, permanent: false, reason: '' });
  private readonly failure = signal<AdminFailure | null>(null);

  protected readonly data = inject<BanDialogData>(MAT_DIALOG_DATA);
  protected readonly minDate = tomorrowStart(new Date());
  protected readonly reasonMaxLength = banReasonMaxLength;
  protected readonly banForm = form(this.model, (path) => {
    disabled(path.endDate, ({ valueOf }) => valueOf(path.permanent));
    validate(path.endDate, ({ value, valueOf }) => {
      if (valueOf(path.permanent)) return undefined;

      const endDate = value();

      if (endDate === null) return { kind: 'dateRequired' };

      return endDate.getTime() < this.minDate.getTime() ? { kind: 'endInPast' } : undefined;
    });
    required(path.reason);
    validate(path.reason, ({ value }) => (isBlank(value()) ? requiredError() : undefined));
    maxLength(path.reason, banReasonMaxLength);
  });
  protected readonly busy = signal(false);
  protected readonly dateMessages = computed(() => ({
    dateRequired: this.resources.translate('admin.ban.dateRequired'),
    endInPast: this.resources.translate('admin.errors.endInPast'),
  }));
  protected readonly reasonMessages = computed(() => ({
    required: this.resources.translate('admin.errors.reasonRequired'),
    maxLength: this.resources.translate(
      'sighting.messages.validation.maxLength',
      banReasonMaxLength,
    ),
  }));
  protected readonly errorText = computed(() => {
    const failure = this.failure();

    return failure ? adminErrorMessage(this.resources, failure) : null;
  });
  protected readonly errorTraceId = computed(() => adminFailureTraceId(this.failure()));

  protected submit(): void {
    this.submitState.markSubmitted();

    if (this.busy() || this.banForm().invalid()) return;

    this.busy.set(true);
    this.dialogRef.disableClose = true;
    this.failure.set(null);
    this.adminApi
      .ban(this.data.userId, banRequestOf(this.model()))
      .pipe(
        finalize(() => {
          this.busy.set(false);
          this.dialogRef.disableClose = false;
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (state) => this.dialogRef.close(state),
        error: (error: unknown) => this.handleFailure(error),
      });
  }

  protected openCalendar(picker: MatDatepicker<Date>, event?: Event): void {
    event?.preventDefault();
    picker.open();
  }

  protected cancel(): void {
    this.dialogRef.close();
  }

  private handleFailure(error: unknown): void {
    const failure = adminFailure(error);

    if (isReportableAdminFailure(error, failure)) {
      this.reporting.report('api-failure', 'admin.ban', error);
    }

    this.failure.set(failure);
  }
}

export function banRequestOf(model: BanModel): BanRequest {
  const reason = model.reason.trim();

  return model.permanent || model.endDate === null
    ? { reason }
    : { endsAt: endOfLocalDayInstant(model.endDate), reason };
}

function isBlank(value: string): boolean {
  return value !== '' && value.trim() === '';
}
