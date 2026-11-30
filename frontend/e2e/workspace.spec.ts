import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function login(page: Page, role: string) {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(`${role}@caseflow.local`);
  await page.getByLabel('Password', { exact: true }).fill(process.env.CASEFLOW_DEMO_PASSWORD || 'CaseFlow-demo-2026!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Incident overview' })).toBeVisible();
}

test('report, assign, discuss, resolve, close, and retain the audit record', async ({ page }) => {
  await login(page, 'admin');
  const title = `E2E checkout timeout ${Date.now()}`;
  await page.getByRole('button', { name: 'Report incident', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: /Incident title/ }).fill(title);
  await dialog.getByRole('textbox', { name: /Description/ }).fill('Checkout requests time out after payment submission.');
  await dialog.getByRole('textbox', { name: /Affected service/ }).fill('Payments API');
  await dialog.getByRole('combobox', { name: 'Priority', exact: true }).selectOption('high');
  await dialog.getByRole('button', { name: 'Report incident', exact: true }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await page.getByRole('combobox', { name: 'Assign responder' }).selectOption({ label: 'Jordan Lee' });
  await page.getByRole('button', { name: 'Update assignment' }).click();
  await expect(page.getByText('Incident owner', { exact: true })).toBeVisible();
  await page.getByLabel('Add an update').fill('Confirmed the issue and started investigation.');
  await page.getByRole('button', { name: 'Post comment' }).click();
  await expect(page.getByText('Confirmed the issue and started investigation.', { exact: true })).toBeVisible();
  for (const state of ['triaged', 'in progress', 'resolved', 'closed']) {
    await page.getByRole('button', { name: `Move to ${state}`, exact: true }).click();
    if (state === 'resolved') await page.getByLabel('Resolution summary').fill('Fixed the gateway timeout and verified successful payment processing.');
    await page.getByRole('button', { name: `Confirm ${state}`, exact: true }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
  }
  await expect(page.getByText('This incident is closed. Its conversation is preserved.')).toBeVisible();
  await page.getByRole('button', { name: 'Activity log', exact: true }).click();
  await expect(page.getByText('Resolved → Closed')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reopen incident' })).toBeVisible();
});

test('reporter cannot see admin-only incidents or team controls', async ({ page }) => {
  await login(page, 'reporter');
  await expect(page.getByRole('link', { name: 'Team & access' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Incidents', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search incidents' }).fill('E2E checkout timeout');
  await expect(page.getByRole('heading', { name: 'No incidents here' })).toBeVisible();
  await page.goto('/team');
  await expect(page.getByRole('heading', { name: 'Incident overview' })).toBeVisible();
});

test('mobile navigation, filtering, and sign out work', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'responder');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('link', { name: 'Incidents', exact: true }).click();
  await page.getByRole('combobox', { name: 'Filter by priority' }).selectOption('critical');
  await expect(page).toHaveURL(/priority=critical/);
  await expect(page.getByRole('table')).toBeVisible();
  const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(pageWidth).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});
