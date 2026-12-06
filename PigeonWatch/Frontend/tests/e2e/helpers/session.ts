import { expect, type Browser, type Page } from '@playwright/test';

export const emptyStorageState = { cookies: [], origins: [] };

export const nearbyGeolocation = {
  geolocation: { latitude: 52.07, longitude: 19.48 },
  permissions: ['geolocation'],
};

export const openFreshPage = async (browser: Browser, baseURL: string | undefined): Promise<Page> => {
  const context = await browser.newContext({
    baseURL,
    storageState: emptyStorageState,
    ...nearbyGeolocation,
  });

  return context.newPage();
};

export const register = async (
  page: Page,
  email: string,
  displayName: string,
  password: string,
): Promise<void> => {
  await page.goto('/register');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Display name').fill(displayName);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('banner').getByRole('button')).toBeVisible();
};

export interface LoginLabels {
  email: string;
  password: string;
  submit: string;
  rejected: RegExp;
}

export const englishLoginLabels: LoginLabels = {
  email: 'Email',
  password: 'Password',
  submit: 'Log in',
  rejected: /Invalid email or password\.|Too many failed attempts\./,
};

export const logIn = async (
  page: Page,
  email: string,
  password: string,
  credentialVariables: string,
  labels: LoginLabels = englishLoginLabels,
): Promise<void> => {
  const rejectedAlert = page.getByRole('alert').filter({ hasText: labels.rejected });
  const attempt: { rejection: string | null } = { rejection: null };

  await page.goto('/login');
  await expect(async () => {
    if (attempt.rejection !== null) return;

    await page.getByLabel(labels.email).fill('');
    await page.getByLabel(labels.email).fill(email);
    await page.getByLabel(labels.password, { exact: true }).fill('');
    await page.getByLabel(labels.password, { exact: true }).fill(password);
    await page.getByRole('button', { name: labels.submit }).click();
    await expect(async () => {
      if (await rejectedAlert.isVisible()) {
        attempt.rejection = (await rejectedAlert.innerText()).trim();

        return;
      }

      expect(new URL(page.url()).pathname.startsWith('/login')).toBe(false);
    }).toPass({ timeout: 5_000 });
  }).toPass();

  if (attempt.rejection !== null) {
    throw new Error(
      `The login was rejected ("${attempt.rejection}"). Check ${credentialVariables}; after 5 failed logins the account is locked for 5 minutes.`,
    );
  }

  await expect(page.getByRole('banner').getByRole('button')).toBeVisible();
};
