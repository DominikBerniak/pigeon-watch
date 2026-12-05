import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatDialogRef } from '@angular/material/dialog';
import { AdminThreadView } from '../admin-thread/admin-thread';
import { closeDialogOnNavigation } from '../message-thread-dialog/message-thread-dialog';

@Component({
  selector: 'app-admin-thread-dialog',
  imports: [AdminThreadView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-thread-dialog.html',
  styleUrl: '../message-thread-dialog/message-thread-dialog.scss',
})
export class AdminThreadDialog {
  private readonly dialogRef = inject<MatDialogRef<AdminThreadDialog>>(MatDialogRef);

  constructor() {
    closeDialogOnNavigation(this.dialogRef);
  }

  protected close(): void {
    this.dialogRef.close();
  }
}
