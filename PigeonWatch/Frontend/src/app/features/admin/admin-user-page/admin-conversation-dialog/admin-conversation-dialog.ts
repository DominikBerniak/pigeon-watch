import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { closeDialogOnNavigation } from '../../../messages/message-thread-dialog/message-thread-dialog';
import { AdminConversation } from '../admin-conversation/admin-conversation';

export interface AdminConversationDialogData {
  readonly userId: string;
  readonly displayName: string;
  readonly canWarn: boolean;
}

@Component({
  selector: 'app-admin-conversation-dialog',
  imports: [AdminConversation],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-conversation-dialog.html',
  styleUrl: '../../../messages/message-thread-dialog/message-thread-dialog.scss',
})
export class AdminConversationDialog {
  private readonly dialogRef = inject<MatDialogRef<AdminConversationDialog>>(MatDialogRef);

  protected readonly data = inject<AdminConversationDialogData>(MAT_DIALOG_DATA);

  constructor() {
    closeDialogOnNavigation(this.dialogRef);
  }

  protected close(): void {
    this.dialogRef.close();
  }
}
