import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Flag, FlagCulture } from './flag';

@Component({
  imports: [Flag],
  template: `<app-flag [culture]="culture()" />`,
})
class FlagHost {
  readonly culture = signal<FlagCulture>('en');
}

describe('Flag', () => {
  it.each<FlagCulture>(['en', 'pl'])('renders the %s flag as a decorative SVG', async (culture) => {
    const fixture = TestBed.createComponent(FlagHost);
    fixture.componentInstance.culture.set(culture);
    await fixture.whenStable();
    const flag: HTMLElement = fixture.nativeElement.querySelector('app-flag');
    const svg = flag.querySelector('svg');

    expect(flag.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('focusable')).toBe('false');
    expect(flag.textContent?.trim()).toBe('');
  });

  it('draws a different flag for each culture', async () => {
    const fixture = TestBed.createComponent(FlagHost);
    const drawings = new Set<string>();

    for (const culture of ['en', 'pl'] as const) {
      fixture.componentInstance.culture.set(culture);
      await fixture.whenStable();
      drawings.add(fixture.nativeElement.querySelector('app-flag svg')?.innerHTML ?? '');
    }

    expect(drawings.size).toBe(2);
  });
});
