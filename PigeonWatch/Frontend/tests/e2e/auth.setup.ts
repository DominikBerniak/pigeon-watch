import { test as setup } from '@playwright/test';
import { logIn } from './helpers/session';

const authFile = 'playwright/.auth/user.json';

setup('sign in once and save the session', async ({ page }) => {
  const username = process.env.E2E_USERNAME;
  const password = process.env.E2E_PASSWORD;
  if (!username || !password) {
    throw new Error('Set E2E_USERNAME and E2E_PASSWORD (see context/foundation/test-stack.md, ## E2E)');
  }

  await logIn(page, username, password, 'E2E_USERNAME and E2E_PASSWORD');

  await page.context().storageState({ path: authFile });
});
