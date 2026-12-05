import { DOCUMENT } from '@angular/common';
import { Injectable, InjectionToken, inject } from '@angular/core';
import { CultureStore, SUPPORTED_CULTURES } from './culture-store';
import { ResourceService } from './resource.service';

export const PAGE_RELOAD = new InjectionToken<() => void>('PAGE_RELOAD', {
  providedIn: 'root',
  factory: () => {
    const document = inject(DOCUMENT);

    return () => document.location.reload();
  },
});

@Injectable({ providedIn: 'root' })
export class CultureSwitcher {
  private readonly resources = inject(ResourceService);
  private readonly cultureStore = inject(CultureStore);
  private readonly supportedCultures = inject(SUPPORTED_CULTURES);
  private readonly reload = inject(PAGE_RELOAD);

  switchTo(culture: string): void {
    if (culture === this.resources.culture()) return;

    if (!this.supportedCultures.includes(culture)) return;

    if (this.cultureStore.save(culture)) this.reload();
  }
}
