import { endOfLocalDayInstant, tomorrowStart } from './ban-end';

describe('ban end', () => {
  it('turns a chosen day into the last millisecond of that local day as an ISO UTC instant', () => {
    const instant = endOfLocalDayInstant(new Date(2026, 11, 24, 15, 30));
    const local = new Date(instant);

    expect(instant).toBe(new Date(2026, 11, 24, 23, 59, 59, 999).toISOString());
    expect(instant.endsWith('Z')).toBe(true);
    expect([local.getFullYear(), local.getMonth(), local.getDate()]).toEqual([2026, 11, 24]);
    expect([
      local.getHours(),
      local.getMinutes(),
      local.getSeconds(),
      local.getMilliseconds(),
    ]).toEqual([23, 59, 59, 999]);
  });

  it('gives the start of tomorrow in the local calendar', () => {
    expect(tomorrowStart(new Date(2026, 11, 2, 9, 30))).toEqual(new Date(2026, 11, 3));
  });

  it('rolls tomorrow over the end of a month and a year', () => {
    expect(tomorrowStart(new Date(2026, 1, 28, 23, 59))).toEqual(new Date(2026, 2, 1));
    expect(tomorrowStart(new Date(2026, 11, 31, 0, 1))).toEqual(new Date(2027, 0, 1));
  });
});
