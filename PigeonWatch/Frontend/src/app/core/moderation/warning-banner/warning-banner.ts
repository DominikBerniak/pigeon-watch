import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { finalize, switchMap } from 'rxjs';
import { isExpectedClientStatus, unexpectedTraceId } from '../../../shared/http/problem-details';
import { Alert } from '../../../shared/ui/alert/alert';
import { ErrorReference } from '../../../shared/ui/error-reference/error-reference';
import { SubmitButton } from '../../../shared/ui/submit-button/submit-button';
import { ConfigurationService } from '../../configuration/configuration.service';
import { ErrorReportingService } from '../../error-reporting/error-reporting.service';
import { TranslatePipe } from '../../resources/translate.pipe';
import { ModerationApi } from '../moderation-api';
import { DateTimePipe } from '../../../shared/ui/date-time/date-time.pipe';

interface AcknowledgeFailure {
  readonly traceId: string | null;
}

@Component({
  selector: 'app-warning-banner',
  imports: [
    DateTimePipe,
    MatButtonModule,
    RouterLink,
    TranslatePipe,
    Alert,
    ErrorReference,
    SubmitButton,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './warning-banner.html',
  styleUrl: './warning-banner.scss',
})
export class WarningBanner {
  private readonly configuration = inject(ConfigurationService);
  private readonly moderationApi = inject(ModerationApi);
  private readonly reporting = inject(ErrorReportingService);

  protected readonly warning = computed(
    () => this.configuration.generalConfig()?.pendingWarning ?? null,
  );
  protected readonly busy = signal(false);
  protected readonly failure = signal<AcknowledgeFailure | null>(null);

  protected acknowledge(event: Event): void {
    event.preventDefault();

    const warning = this.warning();

    if (!warning || this.busy()) return;

    this.busy.set(true);
    this.failure.set(null);
    this.moderationApi
      .acknowledge(warning.id)
      .pipe(
        switchMap(() => this.configuration.loadGeneral()),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({ error: (error: unknown) => this.handleFailure(error) });
  }

  private handleFailure(error: unknown): void {
    this.failure.set({ traceId: unexpectedTraceId(error) ?? null });

    if (!isExpectedClientStatus(error)) {
      this.reporting.report('api-failure', 'moderation.warning.acknowledge', error);
    }
  }
}
