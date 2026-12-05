import { ApplicationRef, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatMenuTrigger } from '@angular/material/menu';
import { SUPPORTED_CULTURES } from '../../../core/resources/culture-store';
import { CultureSwitcher } from '../../../core/resources/culture-switcher';
import { ResourceService } from '../../../core/resources/resource.service';
import { LanguageMenu } from './language-menu';

@Component({
  imports: [LanguageMenu, MatMenuTrigger],
  template: `
    <button type="button" class="trigger" [matMenuTriggerFor]="languageMenu.menu()"></button>
    <app-language-menu #languageMenu="appLanguageMenu" />
  `,
})
class LanguageMenuHost {}

describe('LanguageMenu', () => {
  const culture = signal('en');
  let switchTo: ReturnType<typeof vi.fn<(culture: string) => void>>;

  beforeEach(() => {
    culture.set('en');
    switchTo = vi.fn<(culture: string) => void>();
    TestBed.configureTestingModule({
      providers: [
        { provide: SUPPORTED_CULTURES, useValue: ['en', 'pl'] },
        {
          provide: ResourceService,
          useValue: {
            culture: culture.asReadonly(),
            translate: (key: string) =>
              ({ 'language.names.en': 'English', 'language.names.pl': 'Polski' })[key] ?? key,
          },
        },
        { provide: CultureSwitcher, useValue: { switchTo } },
      ],
    });
  });

  async function open(): Promise<HTMLElement[]> {
    const fixture = TestBed.createComponent(LanguageMenuHost);
    await fixture.whenStable();

    fixture.nativeElement.querySelector('button.trigger').click();
    await TestBed.inject(ApplicationRef).whenStable();

    return Array.from(document.body.querySelectorAll<HTMLElement>('[role="menuitemradio"]'));
  }

  it('lists both languages by their own names, each with its flag', async () => {
    const items = await open();

    expect(items.map((item) => item.textContent?.trim())).toEqual(['English', 'Polski']);
    expect(items.map((item) => item.querySelector('app-flag svg') !== null)).toEqual([true, true]);
    expect(items.map((item) => item.getAttribute('lang'))).toEqual(['en', 'pl']);
  });

  it('marks the current language as checked', async () => {
    culture.set('pl');

    const items = await open();

    expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual(['false', 'true']);
  });

  it('disables the current language so it cannot be picked again', async () => {
    culture.set('pl');

    const items = await open();

    expect(items.map((item) => (item as HTMLButtonElement).disabled)).toEqual([false, true]);

    items[1].click();

    expect(switchTo).not.toHaveBeenCalled();
  });

  it('switches to the language the user selects', async () => {
    const items = await open();

    items[1].click();

    expect(switchTo).toHaveBeenCalledExactlyOnceWith('pl');
  });

  it('exposes the current language for a trigger', () => {
    culture.set('pl');
    const fixture = TestBed.createComponent(LanguageMenu);

    expect(fixture.componentInstance.current()).toEqual({ culture: 'pl', name: 'Polski' });
  });
});
