import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { appConfig, cultureLocaleData, localeIdProvider } from './app.config';
import { cultureStorageKey } from './core/resources/culture-store';
import { defaultCulture, supportedCultures } from './core/resources/generated/snapshots';

describe('appConfig locale', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('has Angular locale data for every bundled culture other than English', () => {
    const translatedCultures = supportedCultures.filter((culture) => culture !== defaultCulture);

    expect(translatedCultures.length).toBeGreaterThan(0);

    for (const culture of translatedCultures) expect(cultureLocaleData[culture]?.[0]).toBe(culture);
  });

  it('provides LOCALE_ID through localeIdProvider', () => {
    expect(appConfig.providers).toContain(localeIdProvider);
  });

  it('resolves LOCALE_ID to the stored culture', () => {
    localStorage.setItem(cultureStorageKey, 'pl');
    TestBed.configureTestingModule({ providers: [localeIdProvider] });

    expect(TestBed.inject(LOCALE_ID)).toBe('pl');
  });

  it('resolves LOCALE_ID to English when nothing is stored', () => {
    TestBed.configureTestingModule({ providers: [localeIdProvider] });

    expect(TestBed.inject(LOCALE_ID)).toBe('en');
  });
});
