import { test, expect, type Page } from '@playwright/test';
import { emptyStorageState, nearbyGeolocation } from './helpers/session';
import { apiResponse } from './helpers/sightings';

test.use({ ...nearbyGeolocation, storageState: emptyStorageState });

const cultureStorageKey = 'pigeonwatch.culture';

const storedCulture = (page: Page): Promise<string | null> =>
  page.evaluate((key) => localStorage.getItem(key), cultureStorageKey);

test('a guest switches the login page to Polish, the choice survives a fresh visit, and the signed-in account menu switches back to English', async ({
  page,
}) => {
  const email = process.env.E2E_USERNAME;
  const password = process.env.E2E_PASSWORD;

  if (!email || !password) {
    throw new Error('Set E2E_USERNAME and E2E_PASSWORD (see context/foundation/test-stack.md, ## E2E)');
  }

  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect(await storedCulture(page)).toBeNull();

  await page.getByRole('button', { name: 'Language English' }).click();

  const polish = page.getByRole('menuitemradio', { name: 'Polski' });

  await expect(page.getByRole('menuitemradio', { name: 'English' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await Promise.all([page.waitForEvent('load'), polish.click()]);

  await expect(page.getByRole('button', { name: 'Zaloguj się' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
  expect(await storedCulture(page)).toBe('pl');

  await page.goto('/login');

  await expect(page.getByRole('button', { name: 'Zaloguj się' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Język Polski' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
  expect(await storedCulture(page)).toBe('pl');

  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Hasło', { exact: true }).fill(password);

  const login = apiResponse(page, 'POST', /\/auth\/login$/);
  await page.getByRole('button', { name: 'Zaloguj się' }).click();

  expect(
    (await login).status(),
    'Check E2E_USERNAME and E2E_PASSWORD; after 5 failed logins the account is locked for 5 minutes.',
  ).toBe(200);

  const polishAccountMenu = page.getByRole('button', { name: /^Menu konta: / });

  await expect(polishAccountMenu).toBeVisible();
  await polishAccountMenu.click();
  await page.getByRole('menuitem', { name: 'Język' }).click();

  const english = page.getByRole('menuitemradio', { name: 'English' });

  await expect(page.getByRole('menuitemradio', { name: 'Polski' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await Promise.all([page.waitForEvent('load'), english.click()]);

  const englishAccountMenu = page.getByRole('button', { name: /^Account menu for / });

  await expect(englishAccountMenu).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect(await storedCulture(page)).toBe('en');

  await englishAccountMenu.click();
  await expect(page.getByRole('menuitem', { name: 'Language' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Log out' })).toBeVisible();
});
