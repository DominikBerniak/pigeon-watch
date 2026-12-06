import { DOCUMENT } from '@angular/common';
import { Injectable, InjectionToken, LOCALE_ID, inject } from '@angular/core';
import { CultureStore, SUPPORTED_CULTURES } from './culture-store';

export const PAGE_RELOAD = new InjectionToken<() => void>('PAGE_RELOAD', {
  providedIn: 'root',
  factory: () => {
    const document = inject(DOCUMENT);

    return () => document.location.reload();
  },
});

@Injectable({ providedIn: 'root' })
export class CultureSwitcher {
  private readonly locale = inject(LOCALE_ID);
  private readonly cultureStore = inject(CultureStore);
  private readonly supportedCultures = inject(SUPPORTED_CULTURES);
  private readonly reload = inject(PAGE_RELOAD);

  switchTo(culture: string): void {
    if (culture === this.locale) return;

    if (!this.supportedCultures.includes(culture)) return;

    if (this.cultureStore.save(culture)) this.reload();
  }
}
