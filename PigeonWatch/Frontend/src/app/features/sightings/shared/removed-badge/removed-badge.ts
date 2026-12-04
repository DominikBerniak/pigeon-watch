import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '../../../../core/resources/translate.pipe';

export type RemovedBadgeReason = 'removed' | 'hidden';

@Component({
  selector: 'app-removed-badge',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './removed-badge.html',
  styleUrl: './removed-badge.scss',
})
export class RemovedBadge {
  readonly reason = input<RemovedBadgeReason>('removed');
}
