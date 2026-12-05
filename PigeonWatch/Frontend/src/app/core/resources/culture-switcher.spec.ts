import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ErrorReportingService } from '../error-reporting/error-reporting.service';
import { SUPPORTED_CULTURES, cultureStorageKey } from './culture-store';
import { CultureSwitcher, PAGE_RELOAD } from './culture-switcher';
import { ResourceService } from './resource.service';

describe('CultureSwitcher', () => {
  const culture = signal('en');
  let reload: ReturnType<typeof vi.fn<() => void>>;
  let report: ReturnType<typeof vi.fn>;
  let switcher: CultureSwitcher;

  beforeEach(() => {
    culture.set('en');
    reload = vi.fn<() => void>();
    report = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: SUPPORTED_CULTURES, useValue: ['en', 'pl'] },
        { provide: ResourceService, useValue: { culture: culture.asReadonly() } },
        { provide: ErrorReportingService, useValue: { report } },
        { provide: PAGE_RELOAD, useValue: reload },
      ],
    });
    switcher = TestBed.inject(CultureSwitcher);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('saves the chosen culture and reloads the page', () => {
    switcher.switchTo('pl');

    expect(localStorage.getItem(cultureStorageKey)).toBe('pl');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('does nothing when the culture is already in use', () => {
    culture.set('pl');

    switcher.switchTo('pl');

    expect(localStorage.getItem(cultureStorageKey)).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it('ignores a culture that is not supported', () => {
    switcher.switchTo('de');

    expect(localStorage.getItem(cultureStorageKey)).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it('reports a failed save once and does not reload', () => {
    const failure = new DOMException('Quota exceeded', 'QuotaExceededError');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw failure;
    });

    switcher.switchTo('pl');

    expect(report).toHaveBeenCalledOnce();
    expect(report).toHaveBeenCalledWith('fallback', 'storage.culture', failure);
    expect(reload).not.toHaveBeenCalled();
  });
});
