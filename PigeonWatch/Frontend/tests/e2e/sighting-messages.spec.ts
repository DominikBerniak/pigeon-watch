import { test, expect } from '@playwright/test';
import { openFreshPage, register } from './helpers/session';
import { apiResponse, reportSighting } from './helpers/sightings';

test('a non-owner messages the reporter, the reporter reads and replies, and each side sees the unread state', async ({
  browser,
  baseURL,
}) => {
  const stamp = Date.now();
  const ownerName = `Owner ${stamp}`;
  const contacterName = `Contacter ${stamp}`;
  const birdName = `Message bird ${stamp}`;
  const firstMessage = `Is the bird still by the fountain at ${stamp}?`;
  const replyText = `Yes, still there at ${stamp}`;
  const password = `E2e-${stamp}-Aa1!`;

  const owner = await openFreshPage(browser, baseURL);
  const contacter = await openFreshPage(browser, baseURL);

  try {
    await register(owner, `message-owner-${stamp}@example.test`, ownerName, password);
    await register(contacter, `message-contacter-${stamp}@example.test`, contacterName, password);

    const { path: sightingPath } = await reportSighting(owner, birdName);
    await expect(owner.getByRole('button', { name: `Message ${ownerName}` })).toHaveCount(0);

    await contacter.goto(sightingPath);
    await expect(contacter.getByRole('heading', { name: birdName })).toBeVisible();
    await contacter.getByRole('button', { name: `Message ${ownerName}` }).click();

    const dialog = contacter.getByRole('dialog', { name: `Message ${ownerName}` });

    await expect(dialog).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Your message' }).fill(firstMessage);

    const started = apiResponse(contacter, 'POST', /\/sightings\/[0-9a-f-]+\/threads$/);
    await dialog.getByRole('button', { name: 'Send message' }).click();

    expect((await started).status()).toBe(201);
    await contacter.waitForURL(/\/messages\/[0-9a-f-]+\/[0-9a-f-]+$/);
    await expect(contacter.getByRole('region', { name: 'Messages, oldest first' })).toContainText(
      firstMessage,
    );

    await contacter.goto('/messages');
    await expect(contacter.getByRole('link', { name: 'Messages', exact: true })).toBeVisible();

    await owner.goto('/messages');

    const ownerBadge = owner.getByRole('banner').getByRole('link', { name: /^Messages/ });
    const ownerRow = owner
      .getByRole('navigation', { name: 'Conversations' })
      .getByRole('link', { name: new RegExp(contacterName) });

    await expect(ownerBadge).toHaveAccessibleName('Messages, 1 unread');
    await expect(ownerBadge).toContainText('1');
    await expect(ownerRow).toContainText('Unread');
    await expect(ownerRow).toContainText(birdName);

    const markedRead = apiResponse(owner, 'PUT', /\/threads\/[0-9a-f-]+\/read$/);
    await ownerRow.click();

    expect((await markedRead).status()).toBe(204);
    await expect(
      owner.getByRole('heading', { name: `Conversation with ${contacterName}` }),
    ).toBeVisible();

    const ownerThread = owner.getByRole('region', { name: 'Messages, oldest first' });

    await expect(ownerThread).toContainText(firstMessage);
    await expect(ownerThread).toContainText(contacterName);
    await expect(ownerBadge).toHaveAccessibleName('Messages');
    await expect(ownerBadge).not.toContainText('1');
    await expect(ownerRow).not.toContainText('Unread');

    await owner.getByRole('textbox', { name: `Reply to ${contacterName}` }).fill(replyText);

    const replied = apiResponse(owner, 'POST', /\/threads\/[0-9a-f-]+\/messages$/);
    await owner.getByRole('button', { name: 'Send', exact: true }).click();

    expect((await replied).status()).toBe(201);
    await expect(ownerThread).toContainText(replyText);
    await expect(ownerBadge).toHaveAccessibleName('Messages');

    await contacter.reload();

    const contacterBadge = contacter.getByRole('banner').getByRole('link', { name: /^Messages/ });
    const contacterRow = contacter
      .getByRole('navigation', { name: 'Conversations' })
      .getByRole('link', { name: new RegExp(ownerName) });

    await expect(contacterBadge).toHaveAccessibleName('Messages, 1 unread');
    await expect(contacterRow).toContainText('Unread');
    await expect(contacterRow).toContainText(birdName);
  } finally {
    await owner.context().close();
    await contacter.context().close();
  }
});
