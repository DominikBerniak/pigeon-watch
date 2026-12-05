import { formatDate } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  LOCALE_ID,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormField, FormRoot, email, form, required } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatMenuTrigger } from '@angular/material/menu';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { safeReturnUrl } from '../../../core/auth/safe-return-url';
import { SessionService } from '../../../core/auth/session.service';
import { ErrorReportingService } from '../../../core/error-reporting/error-reporting.service';
import { ResourceService } from '../../../core/resources/resource.service';
import { TranslatePipe } from '../../../core/resources/translate.pipe';
import {
  Alert,
  ErrorReference,
  FieldErrors,
  Flag,
  FormSubmitState,
  LanguageMenu,
  PageCard,
  SubmitButton,
  provideFormFieldDefaults,
} from '../../../shared/ui';
import {
  AccountBan,
  LoginFailure,
  authErrorMessage,
  isReportableAuthFailure,
  loginFailureResult,
} from '../../../shared/auth/auth-errors';
import { LoginNavigationState } from '../../../shared/auth/login-navigation-state';

interface LoginModel {
  email: string;
  password: string;
}

@Component({
  providers: [provideFormFieldDefaults()],
  selector: 'app-login-page',
  imports: [
    FormField,
    FormRoot,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatMenuTrigger,
    RouterLink,
    TranslatePipe,
    Alert,
    ErrorReference,
    FieldErrors,
    Flag,
    LanguageMenu,
    PageCard,
    SubmitButton,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './login-page.html',
  styleUrl: './login-page.scss',
})
export class LoginPage {
  private readonly session = inject(SessionService);
  private readonly submitState = inject(FormSubmitState);
  private readonly router = inject(Router);
  private readonly resources = inject(ResourceService);
  private readonly reporting = inject(ErrorReportingService);
  private readonly locale = inject(LOCALE_ID);
  private readonly returnUrl = inject(ActivatedRoute).snapshot.queryParamMap.get('returnUrl');
  private readonly navigationState = readNavigationState(this.router);
  private readonly model = signal<LoginModel>({
    email: this.navigationState?.email ?? '',
    password: '',
  });
  private readonly failure = signal<LoginFailure | null>(null);

  protected readonly loginForm = form(this.model, (path) => {
    required(path.email);
    email(path.email);
    required(path.password);
  });
  protected readonly notice = signal(this.navigationState?.notice ?? null);
  protected readonly busy = signal(false);
  protected readonly traceId = computed(() => this.failure()?.traceId ?? null);
  protected readonly formErrorText = computed(() => {
    const failure = this.failure();

    if (!failure) return null;

    if (failure.formError === 'banned') return this.banMessage(failure.ban);

    return authErrorMessage(this.resources, failure.formError);
  });
  protected readonly emailMessages = computed(() => ({
    required: this.resources.translate('auth.validation.required'),
    email: this.resources.translate('auth.validation.email'),
  }));
  protected readonly passwordMessages = computed(() => ({
    required: this.resources.translate('auth.validation.required'),
  }));

  protected submit(): void {
    this.submitState.markSubmitted();

    if (this.busy() || this.loginForm().invalid()) return;

    const credentials = this.model();
    this.busy.set(true);
    this.failure.set(null);
    this.session
      .login(credentials.email, credentials.password)
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: () => void this.router.navigateByUrl(safeReturnUrl(this.returnUrl)),
        error: (error: unknown) => this.handleFailure(error),
      });
  }

  private handleFailure(error: unknown): void {
    const failure = loginFailureResult(error);

    this.failure.set(failure);

    if (isReportableAuthFailure(error, failure.formError)) {
      this.reporting.report('api-failure', 'auth.login', error);
    }
  }

  private banMessage(ban: AccountBan | undefined): string {
    const reason = ban?.reason ?? '';
    const bannedUntil = ban?.bannedUntil;

    if (!bannedUntil) return this.resources.translate('auth.errors.bannedPermanently', reason);

    return this.resources.translate(
      'auth.errors.bannedUntil',
      formatBanDate(bannedUntil, this.locale),
      reason,
    );
  }
}

function formatBanDate(value: string, locale: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return value;

  return formatDate(date, 'mediumDate', locale);
}

function readNavigationState(router: Router): LoginNavigationState | null {
  const state = router.currentNavigation()?.extras.state;

  if (!state || typeof state['email'] !== 'string' || typeof state['notice'] !== 'string') {
    return null;
  }

  return { email: state['email'], notice: state['notice'] };
}
