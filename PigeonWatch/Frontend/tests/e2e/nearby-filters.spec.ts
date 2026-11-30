import { test, expect } from '@playwright/test';
import { emptyStorageState, nearbyGeolocation, register } from './helpers/session';
import { reportSighting } from './helpers/sightings';

test.use({ ...nearbyGeolocation, storageState: emptyStorageState });

test('a criticality filter keeps a matching marker and removes a non-matching one', async ({
  page,
}) => {
  const stamp = Date.now();
  const birdName = `Filter bird ${stamp}`;
  const password = `E2e-${stamp}-Aa1!`;

  await register(page, `filter-${stamp}@example.test`, `Filter tester ${stamp}`, password);

  await reportSighting(page, birdName);

  await page.getByRole('link', { name: 'Back to map' }).click();

  const marker = page.getByRole('button', { name: `${birdName}, Urgent` });
  const criticality = page.getByRole('combobox', { name: 'Criticality' });
  const panel = page.getByRole('listbox');
  const nearbyWith = (query: string) =>
    page.waitForResponse(
      (response) =>
        response.url().includes('/sightings/nearby') && response.url().endsWith(query),
    );

  await expect(marker).toBeVisible();

  await page.getByRole('button', { name: 'Show filters' }).click();
  await criticality.click();
  await expect(panel).toBeVisible();

  const urgentOnly = nearbyWith('criticalities=3');
  await page.getByRole('option', { name: 'Urgent' }).click();
  await urgentOnly;
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  await expect(marker).toBeVisible();

  await criticality.click();
  await expect(panel).toBeVisible();
  await page.getByRole('option', { name: 'Monitor' }).click();

  const monitorOnly = nearbyWith('criticalities=1');
  await page.getByRole('option', { name: 'Urgent' }).click();
  await monitorOnly;
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  await expect(marker).toHaveCount(0);
});
