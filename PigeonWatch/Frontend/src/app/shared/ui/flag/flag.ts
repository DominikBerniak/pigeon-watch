import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type FlagCulture = 'en' | 'pl';

@Component({
  selector: 'app-flag',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './flag.html',
  styleUrl: './flag.scss',
  host: {
    'aria-hidden': 'true',
  },
})
export class Flag {
  readonly culture = input.required<FlagCulture>();
}
