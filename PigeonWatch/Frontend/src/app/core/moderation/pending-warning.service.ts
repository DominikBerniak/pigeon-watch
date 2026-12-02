import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  EMPTY,
  Observable,
  Subject,
  asyncScheduler,
  catchError,
  filter,
  map,
  merge,
  switchMap,
  throttleTime,
} from 'rxjs';
import { isExpectedClientStatus } from '../../shared/http/problem-details';
import { ConfigurationService } from '../configuration/configuration.service';
import { ErrorReportingService } from '../error-reporting/error-reporting.service';

export const pendingWarningNavigationThrottleMilliseconds = 5_000;

type WarningTrigger = 'load' | 'stop';

@Injectable({ providedIn: 'root' })
export class PendingWarningService {
  private readonly configuration = inject(ConfigurationService);
  private readonly reporting = inject(ErrorReportingService);
  private readonly stops = new Subject<WarningTrigger>();
  private readonly navigations = new Subject<void>();
  private active = false;

  constructor() {
    merge(
      this.stops,
      this.navigations.pipe(
        throttleTime(pendingWarningNavigationThrottleMilliseconds, asyncScheduler, {
          leading: true,
          trailing: true,
        }),
        map((): WarningTrigger => 'load'),
      ),
    )
      .pipe(
        filter((trigger) => trigger === 'stop' || this.active),
        switchMap((trigger) => (trigger === 'stop' ? EMPTY : this.refresh())),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  start(): void {
    this.active = true;
  }

  stop(): void {
    this.active = false;
    this.stops.next('stop');
  }

  navigated(): void {
    if (this.active) this.navigations.next();
  }

  private refresh(): Observable<unknown> {
    return this.configuration.refreshGeneral().pipe(
      catchError((error: unknown) => {
        if (!isExpectedClientStatus(error))
          this.reporting.report('api-failure', 'moderation.warning.refresh', error);

        return EMPTY;
      }),
    );
  }
}
