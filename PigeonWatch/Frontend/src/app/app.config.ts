import {
  ApplicationConfig,
  ErrorHandler,
  LOCALE_ID,
  Provider,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localePl from '@angular/common/locales/pl';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, withNavigationErrorHandler } from '@angular/router';
import { routes } from './app.routes';
import { authInterceptor } from './core/auth/auth.interceptor';
import { SessionService } from './core/auth/session.service';
import { AppErrorHandler, reportNavigationError } from './core/error-reporting/app-error-handler';
import { CultureStore } from './core/resources/culture-store';
import { ResourceService } from './core/resources/resource.service';
import { warmupInterceptor } from './core/warmup/warmup.interceptor';

export const cultureLocaleData: Readonly<Record<string, unknown[]>> = { pl: localePl };

for (const data of Object.values(cultureLocaleData)) registerLocaleData(data);

export const localeIdProvider: Provider = {
  provide: LOCALE_ID,
  useFactory: () => inject(CultureStore).selected(),
};

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    localeIdProvider,
    { provide: ErrorHandler, useClass: AppErrorHandler },
    provideRouter(routes, withNavigationErrorHandler(reportNavigationError)),
    provideHttpClient(withInterceptors([authInterceptor, warmupInterceptor])),
    provideAppInitializer(() => {
      inject(SessionService).initialize();
      inject(ResourceService).load().subscribe();
    }),
  ],
};
