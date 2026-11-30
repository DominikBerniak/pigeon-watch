import { test, expect } from '@playwright/test';
import { nearbyGeolocation } from './helpers/session';
import { reportSighting } from './helpers/sightings';

test.use(nearbyGeolocation);

test('risk #4: a reported sighting appears on the nearby map where it was reported', async ({ page }) => {
  const birdName = `Seed bird ${Date.now()}`;

  await reportSighting(page, birdName);
  await expect(page.getByText('52.07000, 19.48000')).toBeVisible();

  await page.getByRole('link', { name: 'Back to map' }).click();

  await expect(page.getByRole('button', { name: `${birdName}, Urgent` })).toBeVisible();
});
