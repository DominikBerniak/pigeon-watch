import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  Observable,
  Subject,
  Subscription,
  catchError,
  combineLatest,
  filter,
  finalize,
  map,
  of,
  startWith,
  switchMap,
  tap,
} from 'rxjs';
import { SessionService } from '../../../core/auth/session.service';
import { GeoPoint } from '../../../core/geolocation/geo-point';
import { ErrorReportingService } from '../../../core/error-reporting/error-reporting.service';
import { ResourceService } from '../../../core/resources/resource.service';
import { TranslatePipe } from '../../../core/resources/translate.pipe';
import { PhotoEncoder } from '../shared/photo-encoder';
import { pickerMapZoom } from '../../../shared/map/map-config';
import { MapMarker } from '../../../shared/map/map-marker';
import { MapView } from '../../../shared/map/map-view/map-view';
import {
  Alert,
  CriticalityBadge,
  DateTimePipe,
  DetailItem,
  DetailList,
  ErrorReference,
  ErrorRetry,
  Icon,
  LoadingIndicator,
  PageCard,
  Tooltip,
} from '../../../shared/ui';
import { isReportableMessageFailure, messageFailure } from '../message-errors';
import {
  SightingModerationAction,
  SightingModerationFailure,
  isReportablePhotoFailure,
  isReportableSightingFailure,
  isReportableSightingModerationFailure,
  sightingFailure,
  sightingModerationErrorMessage,
  sightingModerationFailure,
  sightingModerationFailureTraceId,
} from '../sighting-errors';
import {
  Sighting,
  SightingFilters,
  SightingThread,
  SightingThreadStart,
  sightingCriticalityLabel,
  sightingCriticalityMarker,
  sightingStatusLabel,
} from '../sighting.types';
import {
  NearbyMapReturn,
  readNearbyMapFilters,
  readSightingDetailReturn,
} from '../sighting-list-page/sighting-list-hand-over';
import { SightingsApi } from '../sightings-api';
import {
  MessageOwnerDialog,
  MessageOwnerDialogData,
} from './message-owner-dialog/message-owner-dialog';
import { PhotoDialog, PhotoDialogData } from './photo-dialog/photo-dialog';
import { RemoveSightingDialog } from './remove-sighting-dialog/remove-sighting-dialog';
import { SightingComments } from './sighting-comments/sighting-comments';

type DetailState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'notFound' }
  | { readonly kind: 'error'; readonly traceId?: string }
  | { readonly kind: 'loaded'; readonly sighting: Sighting };

type PhotoState =
  | { readonly kind: 'none' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'error' }
  | { readonly kind: 'loaded'; readonly url: string };

interface ModerationError {
  readonly action: SightingModerationAction;
  readonly failure: SightingModerationFailure;
}

const coordinateDecimals = 5;

@Component({
  selector: 'app-sighting-detail-page',
  imports: [
    DateTimePipe,
    MatButtonModule,
    RouterLink,
    TranslatePipe,
    Alert,
    CriticalityBadge,
    DetailItem,
    DetailList,
    ErrorReference,
    ErrorRetry,
    Icon,
    LoadingIndicator,
    MapView,
    PageCard,
    SightingComments,
    Tooltip,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sighting-detail-page.html',
  styleUrl: './sighting-detail-page.scss',
})
export class SightingDetailPage {
  private readonly route = inject(ActivatedRoute);
  private readonly sightingsApi = inject(SightingsApi);
  private readonly session = inject(SessionService);
  private readonly resources = inject(ResourceService);
  private readonly reporting = inject(ErrorReportingService);
  private readonly photoUrls = inject(PhotoEncoder);
  private readonly dialog = inject(MatDialog);
  private readonly pageTitle = inject(Title);
  private readonly injector = inject(Injector);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly reloads = new Subject<void>();
  private readonly shownSightings = new Subject<Sighting | null>();
  private readonly card = viewChild(PageCard);
  private focusOnSettle = this.router.currentNavigation() !== null;
  private moderationRequest: Subscription | null = null;

  protected readonly returnToList = readSightingDetailReturn(
    this.router.currentNavigation()?.extras.state,
  );
  protected readonly returnToMap = mapReturnOf(
    readNearbyMapFilters(this.router.currentNavigation()?.extras.state),
  );
  protected readonly mapZoom = pickerMapZoom;
  protected readonly state = signal<DetailState>({ kind: 'loading' });
  protected readonly mapShown = signal(false);
  protected readonly photo = signal<PhotoState>({ kind: 'none' });
  protected readonly ownThread = signal<SightingThread | null>(null);
  protected readonly photoUrl = computed(() => {
    const photo = this.photo();

    return photo.kind === 'loaded' ? photo.url : null;
  });
  protected readonly statusLabel = sightingStatusLabel;
  protected readonly criticalityLabel = sightingCriticalityLabel;
  protected readonly criticalityKind = sightingCriticalityMarker;
  protected readonly sighting = computed(() => {
    const state = this.state();

    return state.kind === 'loaded' ? state.sighting : null;
  });
  protected readonly errorTraceId = computed(() => {
    const state = this.state();

    return state.kind === 'error' ? (state.traceId ?? null) : null;
  });
  protected readonly moderating = signal(false);
  protected readonly moderationError = signal<ModerationError | null>(null);
  protected readonly canRemove = computed(
    () => this.session.isAdmin() && this.sighting()?.removedAt === null,
  );
  protected readonly canRestore = computed(() => {
    const removedAt = this.sighting()?.removedAt;

    return this.session.isAdmin() && removedAt !== null && removedAt !== undefined;
  });
  protected readonly moderatorId = computed(() =>
    this.session.isAdmin() ? (this.session.currentUser()?.id ?? null) : null,
  );
  protected readonly hidden = computed(() => {
    const sighting = this.sighting();

    return sighting !== null && (sighting.removedAt !== null || sighting.isReporterBanned);
  });
  protected readonly moderationErrorText = computed(() => {
    const error = this.moderationError();

    return error
      ? sightingModerationErrorMessage(this.resources, error.action, error.failure)
      : null;
  });
  protected readonly moderationErrorTraceId = computed(() =>
    sightingModerationFailureTraceId(this.moderationError()?.failure ?? null),
  );
  protected readonly title = computed(() => {
    const sighting = this.sighting();

    if (!sighting) return this.resources.translate('sighting.detail.title');

    return sighting.name ?? this.resources.translate('sighting.unnamed');
  });
  protected readonly coordinatesText = computed(() => {
    const sighting = this.sighting();

    if (!sighting) return '';

    return this.resources.translate(
      'sighting.detail.coordinates',
      sighting.latitude.toFixed(coordinateDecimals),
      sighting.longitude.toFixed(coordinateDecimals),
    );
  });
  protected readonly position = computed<GeoPoint | null>(() => {
    const sighting = this.sighting();

    return sighting ? { latitude: sighting.latitude, longitude: sighting.longitude } : null;
  });
  protected readonly markers = computed<readonly MapMarker[]>(() => {
    const sighting = this.sighting();

    if (!sighting) return [];

    return [
      {
        id: sighting.id,
        latitude: sighting.latitude,
        longitude: sighting.longitude,
        kind: sightingCriticalityMarker(sighting.criticality),
        label: this.resources.translate(
          'map.markerLabel',
          this.title(),
          this.resources.translate(sightingCriticalityLabel(sighting.criticality)),
        ),
      },
    ];
  });

  constructor() {
    effect(() =>
      this.pageTitle.setTitle(
        this.resources.translate(
          'sighting.detail.pageTitle',
          this.title(),
          this.resources.translate('common.appName'),
        ),
      ),
    );

    this.destroyRef.onDestroy(() => {
      this.moderationRequest?.unsubscribe();
      this.pageTitle.setTitle(this.resources.translate('common.appName'));
    });

    this.shownSightings
      .pipe(
        switchMap((sighting) => this.photoOf(sighting)),
        takeUntilDestroyed(),
      )
      .subscribe((photo) => this.photo.set(photo));

    this.shownSightings
      .pipe(
        switchMap((sighting) => this.ownThreadOf(sighting)),
        takeUntilDestroyed(),
      )
      .subscribe((thread) => this.ownThread.set(thread));

    combineLatest([
      this.route.paramMap.pipe(map((params) => params.get('id') ?? '')),
      this.reloads.pipe(startWith(undefined)),
    ])
      .pipe(
        tap(() => {
          this.mapShown.set(false);
          this.resetModeration();
        }),
        switchMap(([id]) =>
          this.sightingsApi.get(id).pipe(
            map((sighting): DetailState => ({ kind: 'loaded', sighting })),
            catchError((error: unknown) => of(this.failureState(error))),
            startWith<DetailState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.applyState(state));
  }

  protected retry(): void {
    this.reloads.next();
  }

  protected toggleMap(): void {
    this.mapShown.update((shown) => !shown);
  }

  protected openPhoto(url: string): void {
    const title = this.title();

    this.dialog.open<PhotoDialog, PhotoDialogData>(PhotoDialog, {
      autoFocus: 'dialog',
      width: 'var(--pw-photo-dialog-max-width)',
      maxWidth: 'var(--pw-photo-dialog-max-width)',
      data: { url, title, alt: this.resources.translate('sighting.detail.photoAlt', title) },
    });
  }

  protected openMessageDialog(sighting: Sighting): void {
    this.dialog
      .open<MessageOwnerDialog, MessageOwnerDialogData, SightingThreadStart>(MessageOwnerDialog, {
        data: { sightingId: sighting.id, ownerDisplayName: sighting.reporterDisplayName },
      })
      .afterClosed()
      .pipe(filter((started): started is SightingThreadStart => started !== undefined))
      .subscribe(
        (started) => void this.router.navigate(['/messages', sighting.id, started.thread.id]),
      );
  }

  protected confirmRemove(): void {
    const sighting = this.sighting();

    if (!sighting || this.moderating()) return;

    this.dialog
      .open<RemoveSightingDialog, void, boolean>(RemoveSightingDialog)
      .afterClosed()
      .pipe(
        filter((confirmed) => confirmed === true),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.moderate('remove', sighting.id));
  }

  protected restore(): void {
    const sighting = this.sighting();

    if (sighting) this.moderate('restore', sighting.id);
  }

  private moderate(action: SightingModerationAction, id: string): void {
    if (this.moderating()) return;

    const request =
      action === 'remove' ? this.sightingsApi.remove(id) : this.sightingsApi.restore(id);

    this.moderationError.set(null);
    this.moderating.set(true);
    this.moderationRequest = request
      .pipe(finalize(() => this.moderating.set(false)))
      .subscribe({
        next: (sighting) => this.applyState({ kind: 'loaded', sighting }),
        error: (error: unknown) => {
          const failure = sightingModerationFailure(error);

          if (isReportableSightingModerationFailure(error, failure)) {
            this.reporting.report(
              'api-failure',
              action === 'remove' ? 'sighting.remove' : 'sighting.restore',
              error,
            );
          }

          this.moderationError.set({ action, failure });
        },
      });
  }

  private resetModeration(): void {
    this.moderationRequest?.unsubscribe();
    this.moderationRequest = null;
    this.moderating.set(false);
    this.moderationError.set(null);
  }

  private failureState(error: unknown): DetailState {
    const failure = sightingFailure(error);

    if (failure.kind === 'notFound') return { kind: 'notFound' };

    if (isReportableSightingFailure(error, failure)) {
      this.reporting.report('api-failure', 'sighting.detail', error);
    }

    return failure.kind === 'generic' && failure.traceId !== undefined
      ? { kind: 'error', traceId: failure.traceId }
      : { kind: 'error' };
  }

  private photoOf(sighting: Sighting | null): Observable<PhotoState> {
    if (!sighting?.hasPhoto) return of<PhotoState>({ kind: 'none' });

    return this.sightingsApi.photo(sighting.id).pipe(
      switchMap((blob) => this.objectUrlOf(blob)),
      map((url): PhotoState => ({ kind: 'loaded', url })),
      catchError((error: unknown) => {
        if (isReportablePhotoFailure(error)) {
          this.reporting.report('api-failure', 'sighting.detail.photo', error);
        }

        return of<PhotoState>({ kind: 'error' });
      }),
      startWith<PhotoState>({ kind: 'loading' }),
    );
  }

  private ownThreadOf(sighting: Sighting | null): Observable<SightingThread | null> {
    if (!sighting || sighting.isMine) return of(null);

    return this.sightingsApi.threads(sighting.id, 1).pipe(
      map((page) => page.items[0] ?? null),
      catchError((error: unknown) => {
        if (isReportableMessageFailure(error, messageFailure(error))) {
          this.reporting.report('api-failure', 'sighting.threads.load', error);
        }

        return of<SightingThread | null>(null);
      }),
      startWith<SightingThread | null>(null),
    );
  }

  private objectUrlOf(blob: Blob): Observable<string> {
    return new Observable<string>((subscriber) => {
      const url = this.photoUrls.createPreviewUrl(blob);

      subscriber.next(url);

      return () => this.photoUrls.revokePreviewUrl(url);
    });
  }

  private applyState(state: DetailState): void {
    const previous = this.state();

    this.state.set(state);
    this.shownSightings.next(state.kind === 'loaded' ? state.sighting : null);

    if (state.kind === 'loading') {
      if (previous.kind !== 'loading') this.focusOnSettle = true;

      return;
    }

    if (!this.focusOnSettle) {
      this.focusOnSettle = true;

      return;
    }

    afterNextRender(() => this.card()?.focusHeading(), { injector: this.injector });
  }
}

function mapReturnOf(filters: SightingFilters | null): NearbyMapReturn | undefined {
  return filters ? { mapFilters: filters } : undefined;
}
