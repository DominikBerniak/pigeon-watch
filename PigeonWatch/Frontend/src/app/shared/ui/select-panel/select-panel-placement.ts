import { Directive, inject } from '@angular/core';
import { MatSelect } from '@angular/material/select';

export const selectPanelAboveClass = 'pw-select-pane--above';

@Directive({
  selector: 'mat-select[panelClass="pw-select-panel"]',
})
export class SelectPanelPlacement {
  constructor() {
    const select = inject(MatSelect);

    select._positions = select._positions.map((position) => {
      if (position.overlayY !== 'bottom') return position;

      const existing = position.panelClass ?? [];

      return {
        ...position,
        panelClass: [...(Array.isArray(existing) ? existing : [existing]), selectPanelAboveClass],
      };
    });
  }
}
