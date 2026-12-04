import { Component, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatSelect, MatSelectModule } from '@angular/material/select';
import { SelectPanelPlacement, selectPanelAboveClass } from './select-panel-placement';

@Component({
  imports: [MatSelectModule, SelectPanelPlacement],
  template: `
    <mat-select panelClass="pw-select-panel" #placed>
      <mat-option [value]="1">One</mat-option>
    </mat-select>
    <mat-select #plain>
      <mat-option [value]="1">One</mat-option>
    </mat-select>
  `,
})
class SelectHost {
  readonly placed = viewChild.required('placed', { read: MatSelect });
  readonly plain = viewChild.required('plain', { read: MatSelect });
}

function classesOf(panelClass: string | string[] | undefined): string[] {
  if (panelClass === undefined) return [];

  return Array.isArray(panelClass) ? panelClass : [panelClass];
}

describe('SelectPanelPlacement', () => {
  async function render(): Promise<SelectHost> {
    const fixture = TestBed.createComponent(SelectHost);

    await fixture.whenStable();

    return fixture.componentInstance;
  }

  it('marks the positions that open the panel above the field', async () => {
    const host = await render();
    const above = host.placed()._positions.filter((position) => position.overlayY === 'bottom');

    expect(above.length).toBeGreaterThan(0);

    for (const position of above)
      expect(classesOf(position.panelClass)).toContain(selectPanelAboveClass);
  });

  it('keeps the panel classes Material sets on the positions above the field', async () => {
    const host = await render();
    const placed = host.placed()._positions.filter((position) => position.overlayY === 'bottom');
    const plain = host.plain()._positions.filter((position) => position.overlayY === 'bottom');

    expect(
      placed.map((position) =>
        classesOf(position.panelClass).filter((name) => name !== selectPanelAboveClass),
      ),
    ).toEqual(plain.map((position) => classesOf(position.panelClass)));
  });

  it('leaves the positions below the field unmarked', async () => {
    const host = await render();
    const below = host.placed()._positions.filter((position) => position.overlayY === 'top');

    expect(below.length).toBeGreaterThan(0);

    for (const position of below)
      expect(classesOf(position.panelClass)).not.toContain(selectPanelAboveClass);
  });

  it('leaves selects without the pw-select-panel panel class alone', async () => {
    const host = await render();

    for (const position of host.plain()._positions)
      expect(classesOf(position.panelClass)).not.toContain(selectPanelAboveClass);
  });
});
