import {
  ChangeDetectionStrategy,
  Component,
  LOCALE_ID,
  computed,
  inject,
  viewChild,
} from '@angular/core';
import { MatMenu, MatMenuItem } from '@angular/material/menu';
import { SUPPORTED_CULTURES } from '../../../core/resources/culture-store';
import { CultureSwitcher } from '../../../core/resources/culture-switcher';
import { ResourceService } from '../../../core/resources/resource.service';
import { Flag, FlagCulture } from '../flag/flag';

export interface LanguageOption {
  culture: FlagCulture;
  name: string;
}

@Component({
  selector: 'app-language-menu',
  exportAs: 'appLanguageMenu',
  imports: [Flag, MatMenu, MatMenuItem],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './language-menu.html',
  styleUrl: './language-menu.scss',
})
export class LanguageMenu {
  private readonly resources = inject(ResourceService);
  private readonly switcher = inject(CultureSwitcher);
  private readonly supportedCultures = inject(SUPPORTED_CULTURES);
  private readonly locale = inject(LOCALE_ID);

  readonly menu = viewChild.required(MatMenu);
  protected readonly label = computed(() => this.resources.translate('language.label'));
  readonly languages = computed<LanguageOption[]>(() =>
    [
      { culture: 'en' as const, name: this.resources.translate('language.names.en') },
      { culture: 'pl' as const, name: this.resources.translate('language.names.pl') },
    ].filter((language) => this.supportedCultures.includes(language.culture)),
  );
  readonly current = computed<LanguageOption>(() => {
    const languages = this.languages();

    return languages.find((language) => language.culture === this.locale) ?? languages[0];
  });

  protected select(culture: FlagCulture): void {
    if (culture === this.current().culture) return;

    this.switcher.switchTo(culture);
  }
}
