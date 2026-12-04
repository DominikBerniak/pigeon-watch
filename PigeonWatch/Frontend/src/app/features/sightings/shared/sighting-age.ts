export interface SightingAge {
  key: string;
  value: number;
}

const minuteMilliseconds = 60_000;
const hourMilliseconds = 60 * minuteMilliseconds;
const dayMilliseconds = 24 * hourMilliseconds;

export function sightingAge(createdAt: string, now: Date): SightingAge {
  const elapsed = now.getTime() - new Date(createdAt).getTime();

  if (Number.isNaN(elapsed) || elapsed < minuteMilliseconds) {
    return { key: 'sighting.age.justNow', value: 0 };
  }

  const minutes = Math.round(elapsed / minuteMilliseconds);

  if (minutes < 60) {
    return { key: 'sighting.age.minutes', value: minutes };
  }

  const hours = Math.round(elapsed / hourMilliseconds);

  if (hours < 24) {
    return { key: 'sighting.age.hours', value: hours };
  }

  return { key: 'sighting.age.days', value: Math.round(elapsed / dayMilliseconds) };
}
