import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslatePipe } from '../../../core/resources/translate.pipe';
import { Tooltip } from '../../../shared/ui';

@Component({
  selector: 'app-chat-expand-button',
  imports: [MatButtonModule, TranslatePipe, Tooltip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat-expand-button.html',
  styleUrl: './chat-expand-button.scss',
})
export class ChatExpandButton {
  readonly expanded = input(false);
  readonly pressed = output<void>();

  protected readonly label = computed(() =>
    this.expanded() ? 'messages.chat.close' : 'messages.chat.maximize',
  );
}
