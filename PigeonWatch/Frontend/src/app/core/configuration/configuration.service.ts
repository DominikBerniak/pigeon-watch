import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, defer, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { SKIP_AUTH } from '../http/http-context-tokens';

export interface PasswordRules {
  minLength: number;
  requireDigit: boolean;
  requireLowercase: boolean;
  requireUppercase: boolean;
  requireNonAlphanumeric: boolean;
}

export interface DisplayNameRules {
  minLength: number;
  maxLength: number;
}

export interface SightingRules {
  nameMaxLength: number;
  descriptionMaxLength: number;
  behaviourMaxLength: number;
  cooldownSeconds: number;
  nearbyRadiusKm: number;
  photoMaxBytes: number;
  photoMaxDimension: number;
  photoAllowedContentTypes: readonly string[];
}

export interface CommentRules {
  textMaxLength: number;
  cooldownSeconds: number;
  pageSize: number;
}

export interface MessageRules {
  textMaxLength: number;
  pageSize: number;
}

export interface ClientConfiguration {
  passwordRules: PasswordRules;
  displayNameRules: DisplayNameRules;
  sightingRules: SightingRules;
  commentRules: CommentRules;
  messageRules: MessageRules;
}

export interface CurrentUser {
  id: string;
  email: string;
  displayName: string;
  roles: string[];
}

export interface PendingWarning {
  id: string;
  text: string;
  createdAt: string;
}

export interface GeneralConfiguration {
  currentUser: CurrentUser;
  pendingWarning: PendingWarning | null;
}

@Injectable({ providedIn: 'root' })
export class ConfigurationService {
  private readonly http = inject(HttpClient);
  private readonly clientConfigState = signal<ClientConfiguration | null>(null);
  private readonly generalConfigState = signal<GeneralConfiguration | null>(null);
  private generalGeneration = 0;

  readonly clientConfig = this.clientConfigState.asReadonly();
  readonly generalConfig = this.generalConfigState.asReadonly();

  loadClient(): Observable<ClientConfiguration> {
    return this.http
      .get<ClientConfiguration>(`${environment.apiUrl}/configuration/client`, {
        context: new HttpContext().set(SKIP_AUTH, true),
      })
      .pipe(tap((configuration) => this.clientConfigState.set(configuration)));
  }

  loadGeneral(): Observable<GeneralConfiguration> {
    return this.http
      .get<GeneralConfiguration>(`${environment.apiUrl}/configuration/general`)
      .pipe(
        tap((configuration) => {
          this.generalGeneration++;
          this.generalConfigState.set(configuration);
        }),
      );
  }

  refreshGeneral(): Observable<GeneralConfiguration> {
    return defer(() => {
      const generation = this.generalGeneration;

      return this.http
        .get<GeneralConfiguration>(`${environment.apiUrl}/configuration/general`)
        .pipe(
          tap((configuration) => {
            if (
              generation === this.generalGeneration &&
              this.generalConfigState()?.currentUser.id === configuration.currentUser.id
            )
              this.generalConfigState.set(configuration);
          }),
        );
    });
  }

  clearGeneral(): void {
    this.generalGeneration++;
    this.generalConfigState.set(null);
  }
}
