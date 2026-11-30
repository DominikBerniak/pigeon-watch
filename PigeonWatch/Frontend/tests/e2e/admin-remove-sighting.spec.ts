import { test, expect } from '@playwright/test';
import { logIn, openFreshPage, register } from './helpers/session';
import { apiResponse, reportSighting } from './helpers/sightings';

const anyMarkerName = /, (Monitor|Needs help soon|Urgent)$/;
const notAvailable = "This sighting doesn't exist or is no longer available.";
const removedNotice = 'This sighting was removed by an admin.';

test('an admin removes a reporter sighting so it leaves the map for a member and shows as Removed to the reporter, and restoring brings it back', async ({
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
  const reporterName = `Removal reporter ${stamp}`;
  const memberName = `Removal member ${stamp}`;
  const birdName = `Removal bird ${stamp}`;
  const password = `E2e-${stamp}-Aa1!`;
  const markerName = `${birdName}, Urgent`;

  const reporter = await openFreshPage(browser, baseURL);
  const admin = await openFreshPage(browser, baseURL);
  const member = await openFreshPage(browser, baseURL);

  try {
    const general = apiResponse(admin, 'GET', /\/configuration\/general$/);
    await logIn(admin, adminEmail, adminPassword, 'E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');
    const adminRoles = ((await (await general).json()) as { currentUser: { roles: string[] } })
      .currentUser.roles;

    expect(
      adminRoles,
      'E2E_ADMIN_USERNAME must be listed in Moderation:AdminEmails and the API restarted after it registered',
    ).toContain('Admin');

    await register(reporter, `removal-reporter-${stamp}@example.test`, reporterName, password);

    const { path: sightingPath, id: sightingId } = await reportSighting(reporter, birdName);

    await admin.goto(sightingPath);
    await expect(admin.getByRole('heading', { name: birdName })).toBeVisible();
    await expect(admin.getByRole('button', { name: 'Restore', exact: true })).toHaveCount(0);
    await admin.getByRole('button', { name: 'Remove', exact: true }).click();

    const removeDialog = admin.getByRole('dialog', { name: 'Remove this sighting?' });

    await expect(removeDialog).toBeVisible();

    const removed = apiResponse(admin, 'DELETE', /\/sightings\/[0-9a-f-]+$/);
    await removeDialog.getByRole('button', { name: 'Remove sighting' }).click();

    expect((await removed).status()).toBe(200);
    await expect(removeDialog).toBeHidden();
    await expect(admin.getByText(removedNotice)).toBeVisible();
    await expect(admin.getByRole('button', { name: 'Restore', exact: true })).toBeVisible();
    await expect(admin.getByRole('button', { name: 'Remove', exact: true })).toHaveCount(0);

    await reporter.goto('/profile');
    await expect(reporter.getByRole('heading', { name: 'My sightings' })).toBeVisible();

    const reporterRow = reporter.getByRole('link', { name: birdName });

    await expect(reporterRow).toBeVisible();
    await expect(reporterRow).toContainText('Removed');

    await register(member, `removal-member-${stamp}@example.test`, memberName, password);

    await member.goto(sightingPath);
    await expect(member.getByText(notAvailable)).toBeVisible();
    await expect(member.getByRole('heading', { name: birdName })).toHaveCount(0);

    const hiddenNearby = apiResponse(member, 'GET', /\/sightings\/nearby$/);
    await member.goto('/');
    const hiddenItems = ((await (await hiddenNearby).json()) as { items: { id: string }[] }).items;

    expect(hiddenItems.map((item) => item.id)).not.toContain(sightingId);
    await expect(member.getByRole('button', { name: anyMarkerName })).toHaveCount(hiddenItems.length);
    await expect(member.getByRole('button', { name: markerName })).toHaveCount(0);

    const restored = apiResponse(admin, 'POST', /\/sightings\/[0-9a-f-]+\/restore$/);
    await admin.getByRole('button', { name: 'Restore', exact: true }).click();

    expect((await restored).status()).toBe(200);
    await expect(admin.getByText(removedNotice)).toBeHidden();
    await expect(admin.getByRole('button', { name: 'Remove', exact: true })).toBeVisible();

    await member.goto('/');
    await expect(member.getByRole('button', { name: markerName })).toBeVisible();
  } finally {
    await reporter.context().close();
    await admin.context().close();
    await member.context().close();
  }
});
