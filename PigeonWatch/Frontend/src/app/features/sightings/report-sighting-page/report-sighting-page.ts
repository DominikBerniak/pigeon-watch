import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  FormField,
  FormRoot,
  form,
  maxLength,
  required,
  requiredError,
  validate,
} from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Router } from '@angular/router';
import { finalize } from 'rxjs';
import { ConfigurationService } from '../../../core/configuration/configuration.service';
import { GeoPoint } from '../../../core/geolocation/geo-point';
import { ErrorReportingService } from '../../../core/error-reporting/error-reporting.service';
import { ResourceService } from '../../../core/resources/resource.service';
import { TranslatePipe } from '../../../core/resources/translate.pipe';
import { LocationPicker } from '../../../shared/map/location-picker/location-picker';
import {
  Alert,
  ErrorReference,
  FieldErrors,
  FormActions,
  FormSubmitState,
  PageCard,
  SelectPanelPlacement,
  SubmitButton,
  provideFormFieldDefaults,
} from '../../../shared/ui';
import {
  PhotoProblem,
  SightingFailure,
  isPhotoProblem,
  isReportableSightingFailure,
  sightingErrorMessage,
  sightingFailure,
} from '../sighting-errors';
import {
  NewSighting,
  SightingCriticality,
  SightingStatus,
  fallbackSightingRules,
  initialSightingStatuses,
  selectableSightingCriticalities,
  sightingCriticalityLabels,
  sightingStatusLabels,
} from '../sighting.types';
import { SightingsApi } from '../sightings-api';
import { PhotoPicker } from './photo-picker/photo-picker';

interface ReportModel {
  name: string;
  description: string;
  behaviour: string;
  status: string;
  criticality: string;
  location: GeoPoint | null;
  photo: Blob | null;
}

interface PhotoRejection {
  readonly photo: Blob;
  readonly problem: PhotoProblem;
}

const emptyReport: ReportModel = {
  name: '',
  description: '',
  behaviour: '',
  status: '',
  criticality: '',
  location: null,
  photo: null,
};

@Component({
  providers: [provideFormFieldDefaults()],
  selector: 'app-report-sighting-page',
  imports: [
    FormField,
    FormRoot,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    SelectPanelPlacement,
    TranslatePipe,
    Alert,
    ErrorReference,
    FieldErrors,
    FormActions,
    LocationPicker,
    PageCard,
    PhotoPicker,
    SubmitButton,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './report-sighting-page.html',
  styleUrl: './report-sighting-page.scss',
})
export class ReportSightingPage {
  private readonly submitState = inject(FormSubmitState);
  private readonly configuration = inject(ConfigurationService);
  private readonly sightingsApi = inject(SightingsApi);
  private readonly resources = inject(ResourceService);
  private readonly reporting = inject(ErrorReportingService);
  private readonly router = inject(Router);
  private readonly model = signal<ReportModel>({ ...emptyReport });
  private readonly failure = signal<SightingFailure | null>(null);
  private readonly photoRejection = signal<PhotoRejection | null>(null);

  protected readonly statuses = initialSightingStatuses;
  protected readonly criticalities = selectableSightingCriticalities;
  protected readonly statusLabels = sightingStatusLabels;
  protected readonly criticalityLabels = sightingCriticalityLabels;
  protected readonly rules = computed(
    () => this.configuration.clientConfig()?.sightingRules ?? fallbackSightingRules,
  );
  protected readonly reportForm = form(this.model, (path) => {
    maxLength(path.name, () => this.rules().nameMaxLength);
    required(path.description);
    validate(path.description, ({ value }) => (isBlank(value()) ? requiredError() : undefined));
    maxLength(path.description, () => this.rules().descriptionMaxLength);
    required(path.behaviour);
    validate(path.behaviour, ({ value }) => (isBlank(value()) ? requiredError() : undefined));
    maxLength(path.behaviour, () => this.rules().behaviourMaxLength);
    required(path.status);
    required(path.criticality);
    required(path.location);
    validate(path.photo, ({ value }) => {
      const rejection = this.photoRejection();

      return rejection !== null && rejection.photo === value()
        ? { kind: rejection.problem }
        : undefined;
    });
  });
  protected readonly busy = signal(false);
  protected readonly photoProcessing = signal(false);
  protected readonly errorText = computed(() => {
    const failure = this.failure();

    return failure ? sightingErrorMessage(this.resources, failure) : null;
  });
  protected readonly errorTraceId = computed(() => {
    const failure = this.failure();

    return failure?.kind === 'generic' || failure?.kind === 'photoStorageUnavailable'
      ? (failure.traceId ?? null)
      : null;
  });
  protected readonly nameMessages = computed(() => ({
    maxLength: this.maxLengthMessage(this.rules().nameMaxLength),
  }));
  protected readonly descriptionMessages = computed(() => ({
    required: this.resources.translate('auth.validation.required'),
    maxLength: this.maxLengthMessage(this.rules().descriptionMaxLength),
  }));
  protected readonly behaviourMessages = computed(() => ({
    required: this.resources.translate('auth.validation.required'),
    maxLength: this.maxLengthMessage(this.rules().behaviourMaxLength),
  }));
  protected readonly choiceMessages = computed(() => ({
    required: this.resources.translate('auth.validation.required'),
  }));

  protected cancel(): void {
    void this.router.navigate(['/']);
  }

  protected submit(): void {
    this.submitState.markSubmitted();
    this.failure.set(null);

    if (this.busy() || this.photoProcessing() || this.reportForm().invalid()) return;

    const sighting = newSightingOf(this.model());

    if (!sighting) return;

    this.busy.set(true);
    this.sightingsApi
      .create(sighting)
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: (created) => void this.router.navigate(['/sightings', created.id]),
        error: (error: unknown) => this.handleFailure(error, sighting.photo),
      });
  }

  private handleFailure(error: unknown, photo: Blob | null): void {
    const failure = sightingFailure(error);

    if (isPhotoProblem(failure) && photo !== null) {
      this.photoRejection.set({ photo, problem: failure.kind });

      return;
    }

    this.failure.set(failure);

    if (isReportableSightingFailure(error, failure)) {
      this.reporting.report('api-failure', 'sighting.report', error);
    }
  }

  private maxLengthMessage(length: number): string {
    return this.resources.translate('sighting.form.maxLength', length);
  }
}

function isBlank(value: string): boolean {
  return value !== '' && value.trim() === '';
}

function newSightingOf(report: ReportModel): NewSighting | null {
  const location = report.location;

  if (!location) return null;

  const name = report.name.trim();

  return {
    name: name === '' ? null : name,
    description: report.description,
    behaviour: report.behaviour,
    latitude: location.latitude,
    longitude: location.longitude,
    status: Number(report.status) as SightingStatus,
    criticality: Number(report.criticality) as SightingCriticality,
    photo: report.photo,
  };
}
