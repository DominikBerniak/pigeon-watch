import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '../../../core/resources/translate.pipe';

@Component({
  selector: 'app-user-badges',
  imports: [DatePipe, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './user-badges.html',
  styleUrl: './user-badges.scss',
})
export class UserBadges {
  readonly isAdmin = input(false);
  readonly isBanned = input(false);
  readonly banEndsAt = input<string | null>(null);
}
