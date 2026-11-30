import { test, expect } from '@playwright/test';
import { join } from 'node:path';
import { emptyStorageState, nearbyGeolocation, register } from './helpers/session';
import { reportSighting } from './helpers/sightings';

test.use({ ...nearbyGeolocation, storageState: emptyStorageState });

const photoFixture = join(__dirname, 'fixtures', 'pigeon.jpg');

test('a sighting reported with a photo shows the photo on its detail page and a thumbnail in My sightings', async ({
  page,
}) => {
  const stamp = Date.now();
  const birdName = `Photo bird ${stamp}`;
  const password = `E2e-${stamp}-Aa1!`;

  await register(page, `photo-${stamp}@example.test`, `Photo tester ${stamp}`, password);

  const { created } = await reportSighting(page, birdName, { photo: photoFixture });

  expect(created.status()).toBe(201);
  expect(((await created.json()) as { hasPhoto: boolean }).hasPhoto).toBe(true);

  const photo = page.getByRole('img', { name: `Photo of ${birdName}` });

  await expect(photo).toBeVisible();
  await expect(photo).toHaveAttribute('src', /^blob:/);
  await expect
    .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  await expect(page.getByText("We couldn't load the photo right now.")).toHaveCount(0);

  await page.goto('/profile');

  const row = page.locator('li[app-sighting-row]').filter({ hasText: birdName });

  const thumbnail = row.locator('.sighting-row__thumb img');

  await expect(row).toBeVisible();
  await expect(thumbnail).toBeVisible();
  await expect(thumbnail).toHaveAttribute('src', /^blob:/);
  await expect
    .poll(() => thumbnail.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  await expect(row.locator('.sighting-row__thumb svg')).toHaveCount(0);
  await expect(row.getByRole('link')).toContainText('Has a photo');
});
