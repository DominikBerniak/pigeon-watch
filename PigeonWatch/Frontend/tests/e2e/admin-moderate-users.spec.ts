import { test, expect } from '@playwright/test';
import { logIn, openFreshPage, register } from './helpers/session';
import { apiResponse, reportSighting } from './helpers/sightings';

const anyMarkerName = /, (Monitor|Needs help soon|Urgent)$/;

const twoDigits = (value: number): string => String(value).padStart(2, '0');

test('an admin warns, messages, bans and unbans a member, and the ban hides the member sighting from another member until it is lifted', async ({
  browser,
  baseURL,
}) => {
  const adminEmail = process.env.E2E_ADMIN_USERNAME;
  const adminPassword = process.env.E2E_ADMIN_PASSWORD;

  if (!adminEmail || !adminPassword) {
    throw new Error(
      'Set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD (see context/foundation/test-stack.md, ## E2E)',
    );
  }

  const stamp = Date.now();
  const memberName = `Moderated member ${stamp}`;
  const memberEmail = `moderated-member-${stamp}@example.test`;
  const neighbourName = `Moderation neighbour ${stamp}`;
  const birdName = `Moderation bird ${stamp}`;
  const password = `E2e-${stamp}-Aa1!`;
  const markerName = `${birdName}, Urgent`;
  const warningText = `Please keep the descriptions factual (${stamp})`;
  const replyText = `Understood, I will (${stamp})`;
  const banReason = `Repeated off-topic reports (${stamp})`;

  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const tomorrowLabel = tomorrow.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const tomorrowValue = [
    twoDigits(tomorrow.getDate()),
    twoDigits(tomorrow.getMonth() + 1),
    String(tomorrow.getFullYear()),
  ].join('/');

  const member = await openFreshPage(browser, baseURL);
  const admin = await openFreshPage(browser, baseURL);
  const neighbour = await openFreshPage(browser, baseURL);

  try {
    const general = apiResponse(admin, 'GET', /\/configuration\/general$/);
    await logIn(admin, adminEmail, adminPassword, 'E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');
    const adminRoles = ((await (await general).json()) as { currentUser: { roles: string[] } })
      .currentUser.roles;

    expect(
      adminRoles,
      'E2E_ADMIN_USERNAME must be listed in Moderation:AdminEmails and the API restarted after it registered',
    ).toContain('Admin');

    await register(member, memberEmail, memberName, password);

    const { path: sightingPath, id: sightingId } = await reportSighting(member, birdName);

    await admin.goto(sightingPath);
    await expect(admin.getByRole('heading', { name: birdName })).toBeVisible();
    await admin.getByRole('link', { name: `Moderate ${memberName}` }).click();
    await admin.waitForURL(/\/admin\/users\/[0-9a-f-]+$/);
    await expect(admin.getByRole('heading', { name: memberName, exact: true })).toBeVisible();

    const adminConversation = admin.getByRole('region', { name: 'Messages, oldest first' });

    await admin.getByRole('textbox', { name: `Message to ${memberName}` }).fill(warningText);

    const warned = apiResponse(admin, 'POST', /\/admin\/users\/[0-9a-f-]+\/messages$/);
    await admin.getByRole('button', { name: 'Send as warning' }).click();

    expect((await warned).status()).toBe(201);
    await expect(adminConversation).toContainText(warningText);
    await expect(adminConversation).toContainText('Warning');

    await member.reload();

    const banner = member.getByRole('region', { name: 'Warning from the PigeonWatch admin' });

    await expect(banner).toBeVisible();
    await expect(banner).toContainText(warningText);

    const acknowledged = apiResponse(
      member,
      'POST',
      /\/admin-thread\/messages\/[0-9a-f-]+\/acknowledge$/,
    );
    await banner.getByRole('button', { name: 'I understand' }).click();

    expect((await acknowledged).status()).toBe(200);
    await expect(banner).toBeHidden();

    await member.goto('/messages');
    await member
      .getByRole('navigation', { name: 'Conversations' })
      .getByRole('link', { name: /PigeonWatch admin/ })
      .click();
    await member.waitForURL(/\/messages\/admin$/);
    await expect(
      member.getByRole('heading', { name: 'Conversation with the PigeonWatch admin' }),
    ).toBeVisible();

    const memberThread = member.getByRole('region', { name: 'Messages, oldest first' });

    await expect(memberThread).toContainText(warningText);
    await expect(memberThread).toContainText('Acknowledged');
    await expect(memberThread.getByRole('button', { name: 'I understand' })).toHaveCount(0);

    await member.getByRole('textbox', { name: 'Reply to the PigeonWatch admin' }).fill(replyText);

    const replied = apiResponse(member, 'POST', /\/admin-thread\/messages$/);
    await member.getByRole('button', { name: 'Send', exact: true }).click();

    expect((await replied).status()).toBe(201);
    await expect(memberThread).toContainText(replyText);

    const reloadedConversation = apiResponse(admin, 'GET', /\/admin\/users\/[0-9a-f-]+\/messages$/);
    await admin.getByRole('button', { name: 'Refresh', exact: true }).click();

    expect((await reloadedConversation).status()).toBe(200);
    await expect(adminConversation).toContainText(replyText);
    await expect(adminConversation).toContainText('Acknowledged');

    await admin.getByRole('button', { name: 'Ban', exact: true }).click();

    const banDialog = admin.getByRole('dialog', { name: `Ban ${memberName}` });
    const lastDay = banDialog.getByRole('textbox', { name: 'Last day of the ban' });

    await expect(banDialog).toBeVisible();
    await lastDay.click();
    await admin.getByRole('button', { name: tomorrowLabel, exact: true }).click();
    await expect(lastDay).toHaveValue(tomorrowValue);
    await banDialog.getByRole('textbox', { name: 'Reason' }).fill(banReason);

    const banned = apiResponse(admin, 'POST', /\/admin\/users\/[0-9a-f-]+\/ban$/);
    await banDialog.getByRole('button', { name: 'Ban user' }).click();

    expect((await banned).status()).toBe(200);
    await expect(banDialog).toBeHidden();
    await expect(admin.getByRole('button', { name: 'Change ban' })).toBeVisible();
    await expect(admin.getByRole('status').filter({ hasText: 'Banned until' })).toContainText(
      `Reason: ${banReason}`,
    );

    await member.getByRole('button', { name: `Account menu for ${memberName}` }).click();
    await member.getByRole('menuitem', { name: 'Profile' }).click();
    await member.waitForURL(/\/login(\?|$)/);

    await member.getByLabel('Email').fill(memberEmail);
    await member.getByLabel('Password', { exact: true }).fill(password);

    const bannedLogin = apiResponse(member, 'POST', /\/auth\/login$/);
    await member.getByRole('button', { name: 'Log in' }).click();

    expect((await bannedLogin).status()).toBe(401);

    const bannedAlert = member.getByRole('alert').filter({ hasText: 'Your account is banned' });

    await expect(bannedAlert).toContainText('Your account is banned until');
    await expect(bannedAlert).toContainText(`Reason: ${banReason}`);
    expect(new URL(member.url()).pathname).toBe('/login');

    await register(
      neighbour,
      `moderation-neighbour-${stamp}@example.test`,
      neighbourName,
      password,
    );

    const hiddenNearby = apiResponse(neighbour, 'GET', /\/sightings\/nearby$/);
    await neighbour.goto('/');
    const hiddenItems = ((await (await hiddenNearby).json()) as { items: { id: string }[] }).items;

    expect(hiddenItems.map((item) => item.id)).not.toContain(sightingId);
    await expect(neighbour.getByRole('button', { name: anyMarkerName })).toHaveCount(
      hiddenItems.length,
    );
    await expect(neighbour.getByRole('button', { name: markerName })).toHaveCount(0);

    const unbanned = apiResponse(admin, 'POST', /\/admin\/users\/[0-9a-f-]+\/unban$/);
    await admin.getByRole('button', { name: 'Unban' }).click();

    expect((await unbanned).status()).toBe(200);
    await expect(admin.getByRole('button', { name: 'Ban', exact: true })).toBeVisible();
    await expect(admin.getByRole('button', { name: 'Unban' })).toHaveCount(0);

    await logIn(member, memberEmail, password, 'the moderated member registered by this test');

    const shownNearby = apiResponse(neighbour, 'GET', /\/sightings\/nearby$/);
    await neighbour.goto('/');
    const shownItems = ((await (await shownNearby).json()) as { items: { id: string }[] }).items;

    expect(shownItems.map((item) => item.id)).toContain(sightingId);
    await expect(neighbour.getByRole('button', { name: markerName })).toBeVisible();
  } finally {
    await member.context().close();
    await admin.context().close();
    await neighbour.context().close();
  }
});
