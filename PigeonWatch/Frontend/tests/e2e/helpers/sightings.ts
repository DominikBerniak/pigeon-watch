import { expect, type Page, type Response } from '@playwright/test';

export const apiResponse = (page: Page, method: string, path: RegExp): Promise<Response> =>
  page.waitForResponse(
    (response) =>
      path.test(new URL(response.url()).pathname) && response.request().method() === method,
  );

export interface ReportedSighting {
  path: string;
  id: string;
  created: Response;
}

export const reportSighting = async (
  page: Page,
  name: string,
  options: { photo?: string } = {},
): Promise<ReportedSighting> => {
  await page.goto('/sightings/new');
  await expect(page.getByRole('heading', { name: 'Report a sighting' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Name (optional)' }).fill(name);
  await page.getByRole('textbox', { name: 'Description' }).fill('Grey pigeon with a bent wing');
  await page.getByRole('textbox', { name: 'Behaviour' }).fill('Walks but cannot fly');
  await page.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: 'Spotted' }).click();
  await page.getByRole('combobox', { name: 'Criticality' }).click();
  await page.getByRole('option', { name: 'Urgent' }).click();
  await page.getByRole('button', { name: 'Use my location' }).click();
  await expect(page.getByText('No location chosen yet.')).toBeHidden();

  if (options.photo !== undefined) {
    await page.locator('app-photo-picker input[type="file"]').setInputFiles(options.photo);
    await expect(page.getByRole('img', { name: 'Preview of the chosen photo' })).toBeVisible();
  }

  const createdResponse = apiResponse(page, 'POST', /\/sightings$/);
  await page.getByRole('button', { name: 'Report sighting' }).click();
  const created = await createdResponse;

  await page.waitForURL(/\/sightings\/[0-9a-f-]+$/);
  await expect(page.getByRole('heading', { name })).toBeVisible();

  const path = new URL(page.url()).pathname;

  return { path, id: path.split('/').pop() ?? '', created };
};
