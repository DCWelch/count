import { test, expect, chromium } from '@playwright/test';
import { mkdtemp, mkdir } from 'node:fs/promises';
import path from 'node:path';
test.beforeEach(async ({ page }) => {
  page.on('pageerror', err => console.error('Browser error:', err.message));
});

const coffeeTotal = page => page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Coffee', exact: true }) }).locator('.total');
const synced = page => expect(page.locator('html')).toHaveAttribute('data-synced', 'true', { timeout: 30000 });
const offlineReady = page => expect(page.locator('html')).toHaveAttribute('data-offline-ready', 'true');

test('fixed categories, account menu, offline counting and undo', async ({ page, context }) => {
  const failures = []; page.on('pageerror', err => failures.push(err.message));
  await page.goto('./');
  await expect(page.locator('.card h2')).toHaveText(['Ice Cream', 'Coffee', 'Soda']);
  await expect(page.getByRole('button', { name: 'Count Coffee', exact: true })).toBeEnabled();
  await expect(page.locator('select')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Past entry|Manage categories/ })).toHaveCount(0);
  await expect(page.getByText('MAKE IT COUNT')).toHaveCount(0);
  await page.getByRole('button', { name: 'Count Coffee', exact: true }).click();
  await expect(coffeeTotal(page)).toHaveText('1');
  await synced(page); await offlineReady(page);
  await expect(page.locator('#account-menu')).toBeHidden();
  await page.locator('#account-toggle').click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#account-menu')).toBeHidden();
  await expect(page.locator('#account-toggle')).toBeFocused();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Count Coffee', exact: true }).click({ clickCount: 3 });
  await expect(coffeeTotal(page)).toHaveText('4');
  await expect(page.locator('#pending-dot')).toBeVisible();
  await page.waitForTimeout(500);
  await page.reload();
  await expect(coffeeTotal(page)).toHaveText('4');
  await page.locator('#history summary').click();
  await page.locator('#entries button').first().click();
  await expect(coffeeTotal(page)).toHaveText('3');
  await context.setOffline(false);
  await synced(page);
  await page.reload();
  await expect(coffeeTotal(page)).toHaveText('3');
  await synced(page);
  await expect(page.locator('#error')).toBeHidden();
  expect(failures).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/count-mobile.png', fullPage: true });
  await page.locator('#account-toggle').click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign In to Count', exact: true })).toBeVisible();
  expect(await page.locator('body').innerText()).toBe('Sign In to Count');
  const bounds = await page.locator('#sign-in').boundingBox();
  expect(Math.abs(bounds.x + bounds.width / 2 - 195)).toBeLessThan(2);
  expect(Math.abs(bounds.y + bounds.height / 2 - 422)).toBeLessThan(2);
  await page.screenshot({ path: 'test-results/sign-in-mobile.png', fullPage: true });
});

test('pending count and login survive closing the browser and reopening offline', async () => {
  // Keep the profile path short: Chromium cache filenames can exceed Windows MAX_PATH.
  await mkdir('test-results', { recursive: true });
  const profile = await mkdtemp(path.resolve('test-results', 'profile-'));
  let browserContext = await chromium.launchPersistentContext(profile, { headless: true, channel: 'chromium' });
  try {
    let tab = await browserContext.newPage();
    await tab.goto('http://127.0.0.1:4173/count/');
    await expect(tab.getByRole('button', { name: 'Count Coffee', exact: true })).toBeEnabled();
    await synced(tab); await offlineReady(tab);
    await browserContext.setOffline(true);
    await tab.getByRole('button', { name: 'Count Coffee', exact: true }).click();
    await expect(coffeeTotal(tab)).toHaveText('1');
    await expect(tab.locator('#status')).toContainText('waiting to sync');
    await tab.waitForTimeout(500);
    await browserContext.close();
    browserContext = await chromium.launchPersistentContext(profile, { headless: true, channel: 'chromium', offline: true });
    tab = await browserContext.newPage();
    await tab.goto('http://127.0.0.1:4173/count/');
    await expect(coffeeTotal(tab)).toHaveText('1');
    await expect(tab.locator('#status')).toContainText('waiting to sync');
    await tab.getByRole('button', { name: 'Count Coffee', exact: true }).click();
    await expect(coffeeTotal(tab)).toHaveText('2');
    await browserContext.setOffline(false);
    await synced(tab);
  } finally { await browserContext.close(); }
});

test('two devices queue independent events and converge without lost counts', async ({ browser, page, context }) => {
  await page.goto('./');
  await expect(page.getByRole('button', { name: 'Count Coffee', exact: true })).toBeEnabled();
  await synced(page);
  const secondContext = await browser.newContext({ storageState: await context.storageState({ indexedDB: true }) });
  try {
    const second = await secondContext.newPage();
    await second.goto('http://127.0.0.1:4173/count/');
    await expect(coffeeTotal(second)).toHaveText('0');
    await context.setOffline(true); await secondContext.setOffline(true);
    await page.getByRole('button', { name: 'Count Coffee', exact: true }).click({ clickCount: 2 });
    await second.getByRole('button', { name: 'Count Coffee', exact: true }).click({ clickCount: 3 });
    await expect(coffeeTotal(page)).toHaveText('2');
    await expect(coffeeTotal(second)).toHaveText('3');
    await context.setOffline(false); await secondContext.setOffline(false);
    await expect(coffeeTotal(page)).toHaveText('5', { timeout: 30000 });
    await expect(coffeeTotal(second)).toHaveText('5', { timeout: 30000 });
    await synced(page);
    await synced(second);
  } finally { await secondContext.close(); }
});
