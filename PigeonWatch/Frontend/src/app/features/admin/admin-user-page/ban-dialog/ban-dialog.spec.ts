import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { ErrorReportingService } from '../../../../core/error-reporting/error-reporting.service';
import { AdminApi } from '../../admin-api';
import { BanRequest, UserBanState } from '../../admin.types';
import { BanDialog, BanDialogData, banRequestOf } from './ban-dialog';

const banned: UserBanState = {
  isBanned: true,
  endsAt: '2099-01-15T22:59:59.999Z',
  reason: 'Spam',
  bannedAt: '2026-12-02T10:00:00Z',
};

function typedDate(date: Date): string {
  return `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`;
}

describe('BanDialog', () => {
  let ban: ReturnType<typeof vi.fn<(id: string, request: BanRequest) => Observable<UserBanState>>>;
  let report: ReturnType<typeof vi.fn>;
  let closedWith: UserBanState | undefined | null;

  beforeEach(() => {
    ban = vi.fn<(id: string, request: BanRequest) => Observable<UserBanState>>(() => of(banned));
    report = vi.fn();
    closedWith = null;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AdminApi, useValue: { ban } },
        { provide: ErrorReportingService, useValue: { report } },
      ],
    });
  });

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    document.querySelectorAll('app-ban-dialog').forEach((dialog) => dialog.remove());
  });

  async function open(): Promise<HTMLElement> {
    TestBed.inject(MatDialog)
      .open<BanDialog, BanDialogData, UserBanState>(BanDialog, {
        data: { userId: 'user-7', displayName: 'Ola' },
      })
      .afterClosed()
      .subscribe((result) => (closedWith = result));
    await settle();

    return document.querySelector<HTMLElement>('app-ban-dialog')!;
  }

  async function settle(): Promise<void> {
    const app = TestBed.inject(ApplicationRef);

    await app.whenStable();
    app.tick();
    await app.whenStable();
  }

  function dateField(root: HTMLElement): HTMLInputElement {
    return root.querySelector<HTMLInputElement>('input.mat-datepicker-input')!;
  }

  function reasonField(root: HTMLElement): HTMLTextAreaElement {
    return root.querySelector<HTMLTextAreaElement>('textarea')!;
  }

  function type(field: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    field.value = value;
    field.dispatchEvent(new Event('input'));
  }

  async function togglePermanent(root: HTMLElement): Promise<void> {
    root.querySelector<HTMLInputElement>('mat-checkbox input')!.click();
    await settle();
  }

  async function submit(root: HTMLElement): Promise<void> {
    root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
  }

  async function banPermanently(root: HTMLElement, reason: string): Promise<void> {
    await togglePermanent(root);
    type(reasonField(root), reason);
    await submit(root);
  }

  function errors(root: HTMLElement): string[] {
    return [...root.querySelectorAll('mat-error')]
      .map((error) => error.textContent?.trim() ?? '')
      .filter((text) => text !== '');
  }

  it('names the user in the title and offers the date, Permanent and the reason', async () => {
    const root = await open();

    expect(root.querySelector('h2')?.textContent?.trim()).toBe('Ban Ola');
    expect(root.textContent).toContain('Last day of the ban');
    expect(root.querySelector('mat-checkbox')?.textContent?.trim()).not.toBe('');
    expect(reasonField(root)).not.toBeNull();
  });

  it('offers a calendar for the last day with a translated toggle', async () => {
    const root = await open();
    const toggle = root.querySelector<HTMLButtonElement>('mat-datepicker-toggle button');

    expect(toggle).not.toBeNull();
    expect(toggle?.getAttribute('aria-label')).toBe('Open calendar');
  });

  it('takes no typed or pasted text in the date field, so the day comes from the calendar', async () => {
    const root = await open();

    for (const inputType of ['insertText', 'insertFromPaste', 'deleteContentBackward']) {
      const event = new InputEvent('beforeinput', { inputType, cancelable: true, bubbles: true });

      dateField(root).dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);
    }

    expect(dateField(root).getAttribute('inputmode')).toBe('none');
  });

  it('opens the calendar when the date field is clicked', async () => {
    const root = await open();

    dateField(root).click();
    await settle();

    expect(document.querySelector('mat-calendar')).not.toBeNull();
  });

  it('opens the calendar from the keyboard with Enter or Space', async () => {
    for (const key of ['Enter', ' ']) {
      const root = await open();

      dateField(root).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      await settle();

      expect(document.querySelector('mat-calendar')).not.toBeNull();

      TestBed.inject(MatDialog).closeAll();
      await settle();
    }
  });

  it('does not open the calendar while Permanent is checked', async () => {
    const root = await open();

    await togglePermanent(root);
    dateField(root).click();
    dateField(root).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();

    expect(document.querySelector('mat-calendar')).toBeNull();
  });

  it('bans until the end of the day picked in the calendar', async () => {
    const now = new Date();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const root = await open();

    dateField(root).click();
    await settle();

    const cell = [
      ...document.querySelectorAll<HTMLButtonElement>('mat-calendar button.mat-calendar-body-cell'),
    ].find(
      (button) =>
        button.getAttribute('aria-disabled') !== 'true' &&
        button.textContent?.trim() === String(tomorrow.getDate()),
    );

    cell!.click();
    await settle();

    expect(dateField(root).value).toBe(
      [
        String(tomorrow.getDate()).padStart(2, '0'),
        String(tomorrow.getMonth() + 1).padStart(2, '0'),
        String(tomorrow.getFullYear()),
      ].join('/'),
    );

    type(reasonField(root), 'Spam');
    await submit(root);

    expect(ban).toHaveBeenCalledExactlyOnceWith('user-7', {
      endsAt: new Date(
        tomorrow.getFullYear(),
        tomorrow.getMonth(),
        tomorrow.getDate(),
        23,
        59,
        59,
        999,
      ).toISOString(),
      reason: 'Spam',
    });
  });

  it('shows the chosen day as day/month/year', async () => {
    const root = await open();

    type(dateField(root), '5/1/2099');
    dateField(root).dispatchEvent(new Event('blur'));
    await settle();

    expect(dateField(root).value).toBe('05/01/2099');
  });

  it('shows the ban action in the danger tone', async () => {
    const root = await open();

    expect(root.querySelector('app-submit-button')?.getAttribute('data-tone')).toBe('danger');
  });

  it('allows tomorrow as the earliest last day', async () => {
    const now = new Date();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const root = await open();

    type(dateField(root), typedDate(tomorrow));
    type(reasonField(root), 'Spam');
    await submit(root);

    expect(errors(root)).toEqual([]);
    expect(ban).toHaveBeenCalledExactlyOnceWith('user-7', {
      endsAt: new Date(
        tomorrow.getFullYear(),
        tomorrow.getMonth(),
        tomorrow.getDate(),
        23,
        59,
        59,
        999,
      ).toISOString(),
      reason: 'Spam',
    });
  });

  it('sends the end of the chosen local day as an ISO UTC instant and closes with the ban', async () => {
    const root = await open();

    type(dateField(root), '15/1/2099');
    type(reasonField(root), '  Spam  ');
    await submit(root);

    expect(ban).toHaveBeenCalledExactlyOnceWith('user-7', {
      endsAt: new Date(2099, 0, 15, 23, 59, 59, 999).toISOString(),
      reason: 'Spam',
    });
    await vi.waitFor(() => expect(closedWith).toEqual(banned));
  });

  it('disables the date and sends no end when Permanent is checked', async () => {
    const root = await open();

    type(dateField(root), '15/1/2099');
    await togglePermanent(root);

    expect(dateField(root).disabled).toBe(true);

    type(reasonField(root), 'Abuse');
    await submit(root);

    expect(ban).toHaveBeenCalledExactlyOnceWith('user-7', { reason: 'Abuse' });
    expect(ban.mock.calls[0][1]).not.toHaveProperty('endsAt');
  });

  it('asks for a date or Permanent and a reason before sending', async () => {
    const root = await open();

    await submit(root);

    expect(ban).not.toHaveBeenCalled();
    expect(errors(root)).toEqual(['Choose a date or Permanent.', 'Enter a reason.']);
  });

  it('rejects today as the last day', async () => {
    const root = await open();

    type(dateField(root), typedDate(new Date()));
    type(reasonField(root), 'Spam');
    await submit(root);

    expect(ban).not.toHaveBeenCalled();
    expect(errors(root)).toEqual(['Choose a date after today.']);
  });

  it('treats a date the field cannot read as missing and sends nothing', async () => {
    const root = await open();

    type(dateField(root), '31/02/2099x');
    type(reasonField(root), 'Spam');
    await submit(root);

    expect(ban).not.toHaveBeenCalled();
    expect(errors(root)).toEqual(['Choose a date or Permanent.']);
  });

  it('treats a whitespace-only reason as empty', async () => {
    const root = await open();

    await banPermanently(root, '   ');

    expect(ban).not.toHaveBeenCalled();
    expect(errors(root)).toEqual(['Enter a reason.']);
  });

  it('closes without a result on Cancel', async () => {
    const root = await open();

    [...root.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent?.trim() === 'Cancel')!
      .click();
    await settle();

    expect(ban).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(closedWith).toBeUndefined());
  });

  it('keeps the dialog open while the ban is sent', async () => {
    ban.mockReturnValue(NEVER);

    const root = await open();

    await banPermanently(root, 'Spam');

    expect(document.querySelector('app-ban-dialog')).not.toBeNull();
    expect(closedWith).toBeNull();
  });

  it('shows the admin-target message without a report', async () => {
    ban.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({ status: 400, error: { errors: { CannotModerateAdmin: ['No'] } } }),
      ),
    );

    const root = await open();

    await banPermanently(root, 'Spam');

    expect(root.querySelector('app-alert')?.textContent?.trim()).toBe(
      "Admin accounts can't be messaged, warned or banned.",
    );
    expect(report).not.toHaveBeenCalled();
    expect(closedWith).toBeNull();
  });

  it('reports an unexpected failure and shows its reference', async () => {
    const error = new HttpErrorResponse({ status: 500, error: { traceId: '00-ban-01' } });

    ban.mockReturnValue(throwError(() => error));

    const root = await open();

    await banPermanently(root, 'Spam');

    expect(root.querySelector('app-alert')?.textContent).toContain('00-ban-01');
    expect(report).toHaveBeenCalledExactlyOnceWith('api-failure', 'admin.ban', error);
  });

  it('builds the request from the model', () => {
    expect(banRequestOf({ endDate: new Date(2099, 0, 15), permanent: true, reason: ' Spam ' })).toEqual({
      reason: 'Spam',
    });
    expect(banRequestOf({ endDate: new Date(2099, 0, 15), permanent: false, reason: 'Spam' })).toEqual({
      endsAt: new Date(2099, 0, 15, 23, 59, 59, 999).toISOString(),
      reason: 'Spam',
    });
  });
});
