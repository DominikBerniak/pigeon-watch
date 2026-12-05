import {
  UiLabels,
  defaultCulture,
  defaultLabels,
  snapshots,
  supportedCultures,
} from './generated/snapshots';

const placeholderPattern = /\{\d+\}/g;

function placeholdersOf(value: string): string[] {
  return [...new Set(value.match(placeholderPattern) ?? [])].sort();
}

const translatedCultures = supportedCultures.filter((culture) => culture !== defaultCulture);

describe('label parity', () => {
  it('bundles a Polish snapshot', () => {
    expect(supportedCultures).toContain('pl');
  });

  describe.each(translatedCultures)('%s', (culture) => {
    let labels: UiLabels;

    beforeAll(async () => {
      labels = await snapshots[culture]();
    });

    it('has exactly the English keys', () => {
      expect(Object.keys(labels).sort()).toEqual(Object.keys(defaultLabels).sort());
    });

    it('has no blank values', () => {
      const blank = Object.entries(labels)
        .filter(([, value]) => value.trim() === '')
        .map(([key]) => key);

      expect(blank).toEqual([]);
    });

    it('keeps the English placeholders in every value', () => {
      const mismatched = Object.entries(defaultLabels)
        .filter(([key]) => Object.hasOwn(labels, key))
        .filter(
          ([key, value]) =>
            placeholdersOf(labels[key]).join(',') !== placeholdersOf(value).join(','),
        )
        .map(([key]) => key);

      expect(mismatched).toEqual([]);
    });
  });
});
