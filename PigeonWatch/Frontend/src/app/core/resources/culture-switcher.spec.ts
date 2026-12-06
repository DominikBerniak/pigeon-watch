import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ErrorReportingService } from '../error-reporting/error-reporting.service';
import { SUPPORTED_CULTURES, cultureStorageKey } from './culture-store';
import { CultureSwitcher, PAGE_RELOAD } from './culture-switcher';

describe('CultureSwitcher', () => {
  let reload: ReturnType<typeof vi.fn<() => void>>;
  let report: ReturnType<typeof vi.fn>;
  let switcher: CultureSwitcher;

  function setUp(locale: string): void {
    TestBed.configureTestingModule({
      providers: [
        { provide: SUPPORTED_CULTURES, useValue: ['en', 'pl'] },
        { provide: LOCALE_ID, useValue: locale },
        { provide: ErrorReportingService, useValue: { report } },
        { provide: PAGE_RELOAD, useValue: reload },
      ],
    });
    switcher = TestBed.inject(CultureSwitcher);
  }

  beforeEach(() => {
    reload = vi.fn<() => void>();
    report = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('saves the chosen culture and reloads the page', () => {
    setUp('en');

    switcher.switchTo('pl');

    expect(localStorage.getItem(cultureStorageKey)).toBe('pl');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('does nothing when the culture is already in use', () => {
    setUp('pl');

    switcher.switchTo('pl');

    expect(localStorage.getItem(cultureStorageKey)).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it('switches back to English when the page runs in Polish, even if the labels fell back to English', () => {
    localStorage.setItem(cultureStorageKey, 'pl');
    setUp('pl');

    switcher.switchTo('en');

    expect(localStorage.getItem(cultureStorageKey)).toBe('en');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('reloads into the chosen culture when another tab already stored it', () => {
    localStorage.setItem(cultureStorageKey, 'pl');
    setUp('en');

    switcher.switchTo('pl');

    expect(localStorage.getItem(cultureStorageKey)).toBe('pl');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('ignores a culture that is not supported', () => {
    setUp('en');

    switcher.switchTo('de');

    expect(localStorage.getItem(cultureStorageKey)).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it('reports a failed save once and does not reload', () => {
    const failure = new DOMException('Quota exceeded', 'QuotaExceededError');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw failure;
    });
    setUp('en');

    switcher.switchTo('pl');

    expect(report).toHaveBeenCalledOnce();
    expect(report).toHaveBeenCalledWith('fallback', 'storage.culture', failure);
    expect(reload).not.toHaveBeenCalled();
  });
});
