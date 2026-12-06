import { ApplicationRef, Component, LOCALE_ID } from '@angular/core';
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
  let switchTo: ReturnType<typeof vi.fn<(culture: string) => void>>;

  beforeEach(() => {
    switchTo = vi.fn<(culture: string) => void>();
    TestBed.configureTestingModule({
      providers: [
        { provide: SUPPORTED_CULTURES, useValue: ['en', 'pl'] },
        { provide: LOCALE_ID, useValue: 'en' },
        {
          provide: ResourceService,
          useValue: {
            translate: (key: string) =>
              (
                {
                  'language.label': 'Language',
                  'language.names.en': 'English',
                  'language.names.pl': 'Polski',
                } as Record<string, string>
              )[key] ?? key,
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

  it('names the menu panel', async () => {
    await open();

    expect(document.body.querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe('Language');
  });

  it('marks the current language as checked', async () => {
    TestBed.overrideProvider(LOCALE_ID, { useValue: 'pl' });

    const items = await open();

    expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual(['false', 'true']);
  });

  it('marks the current language disabled but keeps it reachable from the keyboard', async () => {
    TestBed.overrideProvider(LOCALE_ID, { useValue: 'pl' });

    const items = await open();

    expect(items.map((item) => item.getAttribute('aria-disabled'))).toEqual([null, 'true']);
    expect(items.map((item) => item.getAttribute('tabindex'))).toEqual(['0', '0']);

    items[1].click();

    expect(switchTo).not.toHaveBeenCalled();
  });

  it('switches to the language the user selects', async () => {
    const items = await open();

    items[1].click();

    expect(switchTo).toHaveBeenCalledExactlyOnceWith('pl');
  });

  it('exposes the current language for a trigger', () => {
    TestBed.overrideProvider(LOCALE_ID, { useValue: 'pl' });
    const fixture = TestBed.createComponent(LanguageMenu);

    expect(fixture.componentInstance.current()).toEqual({ culture: 'pl', name: 'Polski' });
  });
});
