import { test, expect } from '@playwright/test';
import { openFreshPage, register } from './helpers/session';
import { apiResponse, reportSighting } from './helpers/sightings';

const lockedHint =
  "The description can't change any more because someone else has commented on this sighting or contacted you about it.";

test('another user comment locks the owner description while a status change still saves, and deleting the comment unlocks it', async ({
  browser,
  baseURL,
}) => {
  const stamp = Date.now();
  const ownerName = `Edit owner ${stamp}`;
  const commenterName = `Edit commenter ${stamp}`;
  const birdName = `Edit bird ${stamp}`;
  const editedDescription = `Grey pigeon with a bent left wing, seen at ${stamp}`;
  const commentText = `Saw it by the bins at ${stamp}`;
  const password = `E2e-${stamp}-Aa1!`;
  const updatePath = /\/sightings\/[0-9a-f-]+$/;

  const owner = await openFreshPage(browser, baseURL);
  const commenter = await openFreshPage(browser, baseURL);

  try {
    await register(owner, `edit-owner-${stamp}@example.test`, ownerName, password);
    await register(commenter, `edit-commenter-${stamp}@example.test`, commenterName, password);

    const { path: sightingPath } = await reportSighting(owner, birdName);
    const editPath = `${sightingPath}/edit`;
    const ownerDescription = owner.getByRole('textbox', { name: 'Description' });
    const ownerFacts = owner.locator('.sighting-detail__facts');

    await owner.getByRole('link', { name: 'Edit', exact: true }).click();
    await owner.waitForURL((url) => url.pathname === editPath);
    await expect(owner.getByRole('heading', { name: 'Edit sighting' })).toBeVisible();
    await expect(ownerDescription).toBeEnabled();
    await ownerDescription.fill(editedDescription);

    const described = apiResponse(owner, 'PUT', updatePath);
    await owner.getByRole('button', { name: 'Save changes' }).click();

    expect((await described).status()).toBe(200);
    await owner.waitForURL((url) => url.pathname === sightingPath);
    await expect(owner.getByText(editedDescription)).toBeVisible();
    await expect(ownerFacts).toContainText('Spotted');

    await commenter.goto(sightingPath);
    await expect(commenter.getByRole('heading', { name: birdName })).toBeVisible();
    await commenter.getByRole('button', { name: 'Show comments' }).click();
    await commenter.getByRole('textbox', { name: 'Add a comment' }).fill(commentText);

    const posted = apiResponse(commenter, 'POST', /\/sightings\/[0-9a-f-]+\/comments$/);
    await commenter.getByRole('button', { name: 'Post comment' }).click();

    expect((await posted).status()).toBe(201);

    const comment = commenter
      .getByRole('region', { name: 'Comments, newest first' })
      .locator('li')
      .first();

    await expect(comment).toContainText(commentText);

    await owner.goto(editPath);
    await expect(owner.getByRole('heading', { name: 'Edit sighting' })).toBeVisible();
    await expect(ownerDescription).toBeDisabled();
    await expect(ownerDescription).toHaveValue(editedDescription);
    await expect(owner.getByText(lockedHint)).toBeVisible();
    await owner.getByRole('combobox', { name: 'Status' }).click();
    await owner.getByRole('option', { name: 'Caught' }).click();

    const caught = apiResponse(owner, 'PUT', updatePath);
    await owner.getByRole('button', { name: 'Save changes' }).click();

    expect((await caught).status()).toBe(200);
    await owner.waitForURL((url) => url.pathname === sightingPath);
    await expect(ownerFacts).toContainText('Caught');
    await expect(owner.getByText(editedDescription)).toBeVisible();

    await comment.getByRole('button', { name: 'Delete' }).click();

    const dialog = commenter.getByRole('dialog', { name: 'Delete this comment?' });

    await expect(dialog).toBeVisible();

    const deleted = apiResponse(
      commenter,
      'DELETE',
      /\/sightings\/[0-9a-f-]+\/comments\/[0-9a-f-]+$/,
    );
    await dialog.getByRole('button', { name: 'Delete comment' }).click();

    expect((await deleted).status()).toBe(200);
    await expect(comment).toHaveText('Comment deleted');

    await owner.goto(editPath);
    await expect(owner.getByRole('heading', { name: 'Edit sighting' })).toBeVisible();
    await expect(ownerDescription).toBeEnabled();
    await expect(ownerDescription).toHaveValue(editedDescription);
    await expect(owner.getByText(lockedHint)).toBeHidden();

    await commenter.reload();
    await expect(commenter.getByRole('heading', { name: birdName })).toBeVisible();
    await expect(commenter.getByRole('button', { name: 'Show map' })).toBeVisible();
    await expect(commenter.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);
    await expect(commenter.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
  } finally {
    await owner.context().close();
    await commenter.context().close();
  }
});
