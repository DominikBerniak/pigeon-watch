import { defaultLabels } from '../../../core/resources/generated/snapshots';
import { sightingAge } from './sighting-age';

const now = new Date('2026-10-11T12:00:00Z');

function ago(milliseconds: number): string {
  return new Date(now.getTime() - milliseconds).toISOString();
}

const second = 1000;
const minute = 60 * second;
const hour = 60 * minute;
const day = 24 * hour;

describe('sightingAge', () => {
  it.each([
    ['in the future', -5 * minute, 'sighting.age.justNow', 0],
    ['at the same instant', 0, 'sighting.age.justNow', 0],
    ['just under a minute', minute - second, 'sighting.age.justNow', 0],
    ['exactly one minute', minute, 'sighting.age.minutes', 1],
    ['1 min 29 s, rounded down', minute + 29 * second, 'sighting.age.minutes', 1],
    ['1 min 30 s, rounded up', minute + 30 * second, 'sighting.age.minutes', 2],
    ['59 minutes 29 seconds', 59 * minute + 29 * second, 'sighting.age.minutes', 59],
    ['59 minutes 30 seconds as one hour', 59 * minute + 30 * second, 'sighting.age.hours', 1],
    ['exactly one hour', hour, 'sighting.age.hours', 1],
    ['1 h 20 min, rounded down', hour + 20 * minute, 'sighting.age.hours', 1],
    ['1 h 42 min, rounded up', hour + 42 * minute, 'sighting.age.hours', 2],
    ['23 h 29 min', 23 * hour + 29 * minute, 'sighting.age.hours', 23],
    ['23 h 30 min as one day', 23 * hour + 30 * minute, 'sighting.age.days', 1],
    ['exactly one day', day, 'sighting.age.days', 1],
    ['a day and a half, rounded up', day + 12 * hour, 'sighting.age.days', 2],
    ['forty days', 40 * day + 5 * hour, 'sighting.age.days', 40],
  ])('reports %s with %s', (_, elapsed, key, value) => {
    expect(sightingAge(ago(elapsed), now)).toEqual({ key, value });
  });

  it('treats an unreadable date as just now', () => {
    expect(sightingAge('not a date', now)).toEqual({ key: 'sighting.age.justNow', value: 0 });
  });

  it('uses only keys that exist, with one placeholder for the counted units', () => {
    const keys = [
      'sighting.age.justNow',
      'sighting.age.minutes',
      'sighting.age.hours',
      'sighting.age.days',
    ];

    expect(keys.filter((key) => !Object.hasOwn(defaultLabels, key))).toEqual([]);
    expect(keys.slice(1).map((key) => defaultLabels[key].includes('{0}'))).toEqual([
      true,
      true,
      true,
    ]);
  });
});
