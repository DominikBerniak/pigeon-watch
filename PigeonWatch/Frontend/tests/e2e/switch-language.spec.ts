import { test, expect, type Page } from '@playwright/test';
import { emptyStorageState, logIn, nearbyGeolocation, type LoginLabels } from './helpers/session';

test.use({ ...nearbyGeolocation, storageState: emptyStorageState });

const cultureStorageKey = 'pigeonwatch.culture';

const polishLoginLabels: LoginLabels = {
  email: 'E-mail',
  password: 'Hasło',
  submit: 'Zaloguj się',
  rejected: /Nieprawidłowy e-mail lub hasło\.|Zbyt wiele nieudanych prób\./,
};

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

  await logIn(page, email, password, 'E2E_USERNAME and E2E_PASSWORD', polishLoginLabels);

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
