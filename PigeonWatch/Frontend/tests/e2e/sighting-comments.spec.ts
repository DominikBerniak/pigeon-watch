import { test, expect } from '@playwright/test';
import { emptyStorageState, nearbyGeolocation, register } from './helpers/session';
import { apiResponse, reportSighting } from './helpers/sightings';

test.use({ ...nearbyGeolocation, storageState: emptyStorageState });

const commentPath = /\/comments(\/[0-9a-f-]+)?$/;

test('a comment is posted at the top, an immediate edit hits the cooldown, and a confirmed delete leaves the placeholder', async ({
  page,
}) => {
  const stamp = Date.now();
  const birdName = `Comment bird ${stamp}`;
  const displayName = `Comment tester ${stamp}`;
  const commentText = `Still under the bench at ${stamp}`;
  const password = `E2e-${stamp}-Aa1!`;

  await register(page, `comment-${stamp}@example.test`, displayName, password);

  await reportSighting(page, birdName);

  const heading = page.getByRole('heading', { name: /^Comments/ });
  const toggle = page.getByRole('button', { name: 'Show comments' });

  await expect(heading).toHaveText('Comments (0)');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(page.getByRole('button', { name: 'Hide comments' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(page.getByText('No comments yet. Be the first to add one.')).toBeVisible();

  await page.getByRole('textbox', { name: 'Add a comment' }).fill(commentText);

  const posted = apiResponse(page, 'POST', commentPath);
  await page.getByRole('button', { name: 'Post comment' }).click();

  expect((await posted).status()).toBe(201);
  await expect(heading).toHaveText('Comments (1)');
  await expect(page.getByRole('textbox', { name: 'Add a comment' })).toHaveValue('');

  const list = page.getByRole('region', { name: 'Comments, newest first' });
  const first = list.locator('li').first();

  await expect(first).toContainText(displayName);
  await expect(first).toContainText(commentText);

  await first.getByRole('button', { name: 'Edit' }).click();

  const editField = first.getByRole('textbox', { name: 'Edit your comment' });

  await expect(editField).toBeFocused();
  await editField.fill(`${commentText} (edited)`);

  const edited = apiResponse(page, 'PUT', commentPath);
  await first.getByRole('button', { name: 'Save' }).click();

  expect((await edited).status()).toBe(400);
  await expect(first.getByRole('alert')).toHaveText(
    /You can post or edit another comment in \d+ seconds\./,
  );
  await expect(editField).toHaveValue(`${commentText} (edited)`);

  await first.getByRole('button', { name: 'Cancel' }).click();
  await expect(first).toContainText(commentText);
  await expect(first).not.toContainText('(edited)');

  await first.getByRole('button', { name: 'Delete' }).click();

  const dialog = page.getByRole('dialog', { name: 'Delete this comment?' });

  await expect(dialog).toBeVisible();

  const deleted = apiResponse(page, 'DELETE', commentPath);
  await dialog.getByRole('button', { name: 'Delete comment' }).click();

  expect((await deleted).status()).toBe(200);
  await expect(dialog).toBeHidden();
  await expect(first).toHaveText('Comment deleted');
  await expect(first).not.toContainText(displayName);
  await expect(first.getByRole('button')).toHaveCount(0);
  await expect(heading).toHaveText('Comments (1)');
});
