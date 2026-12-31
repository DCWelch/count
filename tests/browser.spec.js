import { test, expect, chromium } from '@playwright/test';
import { mkdtemp, mkdir } from 'node:fs/promises';
import path from 'node:path';
test.beforeEach(async ({ page }) => {
  page.on('pageerror', err => console.error('Browser error:', err.message));
});

test('counts survive offline reload, undo and retrospective entry; cached shell is complete', async ({ page, context }) => {
  const failures = []; page.on('pageerror', err => failures.push(err.message));
  await page.goto('./');
  await expect(page.getByRole('button', { name: 'Add a category', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add a category', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('Coffee');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.card h2')).toHaveText('Coffee');
  await page.getByRole('button', { name: 'Count Coffee', exact: true }).click();
  await expect(page.locator('.total')).toHaveText('1');
  await expect(page.locator('#status')).toHaveText('All changes synced');
  await expect(page.locator('#offline-ready')).toHaveText('App saved for offline use.');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.locator('.total')).toHaveText('1');
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Count Coffee', exact: true }).click({ clickCount: 3 });
  await expect(page.locator('.total')).toHaveText('4');
  await expect(page.locator('#status')).toContainText('waiting to sync');
  // Allow IndexedDB's transaction to commit before simulating closing/reopening.
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.locator('.total')).toHaveText('4');
  await page.locator('#history summary').click();
  await page.locator('#entries button').first().click();
  await expect(page.locator('.total')).toHaveText('3');
  await page.getByRole('button', { name: 'Past entry' }).click();
  await page.getByLabel('When', { exact: true }).fill('2025-12-31T23:30');
  await page.getByLabel('Quantity', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Add entry', exact: true }).click();
  await expect(page.locator('.total')).toHaveText('5');
  await page.getByLabel('Count period').selectOption('2025');
  await expect(page.locator('.total')).toHaveText('2');
  await page.getByLabel('Count period').selectOption('all');
  await context.setOffline(false);
  await expect(page.locator('#status')).toHaveText('All changes synced', { timeout: 30000 });
  await page.reload();
  await expect(page.locator('.total')).toHaveText('5');
  await page.getByRole('button', { name: 'Manage categories' }).click();
  await page.getByRole('button', { name: '＋ Subcategory' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Matcha');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.breakdown')).toContainText('Matcha 0');
  await page.getByRole('button', { name: 'Count Coffee', exact: true }).click();
  await page.getByRole('button', { name: 'Matcha', exact: true }).click();
  await expect(page.locator('.total')).toHaveText('6');
  await expect(page.locator('#status')).toHaveText('All changes synced');
  await expect(page.locator('.breakdown')).toContainText('Matcha 1');
  await page.getByRole('button', { name: 'Manage categories' }).click();
  await page.getByRole('button', { name: 'Archive', exact: true }).first().click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.card')).toHaveCount(0);
  await page.getByRole('button', { name: 'Manage categories' }).click();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.total')).toHaveText('6');
  await expect(page.locator('#error')).toBeHidden();
  expect(failures).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/count-mobile.png', fullPage: true });
});

test('pending count and login survive closing the browser and reopening offline', async () => {
  // Keep the profile path short: Chromium cache filenames can exceed Windows MAX_PATH.
  await mkdir('test-results', { recursive: true });
  const profile = await mkdtemp(path.resolve('test-results', 'profile-'));
  let browserContext = await chromium.launchPersistentContext(profile, { headless: true, channel: 'chromium' });
  try {
    let tab = await browserContext.newPage();
    await tab.goto('http://127.0.0.1:4173/count/');
    await tab.getByRole('button', { name: 'Add a category', exact: true }).click();
    await tab.getByLabel('Name', { exact: true }).fill('Books');
    await tab.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(tab.locator('#status')).toHaveText('All changes synced');
    try { await expect(tab.locator('#offline-ready')).toHaveText('App saved for offline use.', { timeout: 30000 }); }
    catch (err) {
      console.log('Offline diagnostic:', await tab.evaluate(async () => ({ registrations: (await navigator.serviceWorker.getRegistrations()).map(r => ({ active: r.active?.state, installing: r.installing?.state, waiting: r.waiting?.state })), caches: await caches.keys() })));
      throw err;
    }
    await browserContext.setOffline(true);
    await tab.getByRole('button', { name: 'Count Books', exact: true }).click();
    await expect(tab.locator('.total')).toHaveText('1');
    await expect(tab.locator('#status')).toContainText('waiting to sync');
    await tab.waitForTimeout(500);
    await browserContext.close();
    browserContext = await chromium.launchPersistentContext(profile, { headless: true, channel: 'chromium', offline: true });
    tab = await browserContext.newPage();
    await tab.goto('http://127.0.0.1:4173/count/');
    await expect(tab.locator('.total')).toHaveText('1');
    await expect(tab.locator('#status')).toContainText('waiting to sync');
    await tab.getByRole('button', { name: 'Count Books', exact: true }).click();
    await expect(tab.locator('.total')).toHaveText('2');
    await browserContext.setOffline(false);
    await expect(tab.locator('#status')).toHaveText('All changes synced', { timeout: 30000 });
  } finally { await browserContext.close(); }
});

test('two devices queue independent events and converge without lost counts', async ({ browser, page, context }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Add a category', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('Walks');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.total')).toHaveText('0');
  await expect(page.locator('#status')).toHaveText('All changes synced');
  const secondContext = await browser.newContext({ storageState: await context.storageState({ indexedDB: true }) });
  try {
    const second = await secondContext.newPage();
    await second.goto('http://127.0.0.1:4173/count/');
    await expect(second.locator('.total')).toHaveText('0');
    await context.setOffline(true); await secondContext.setOffline(true);
    await page.getByRole('button', { name: 'Count Walks', exact: true }).click({ clickCount: 2 });
    await second.getByRole('button', { name: 'Count Walks', exact: true }).click({ clickCount: 3 });
    await expect(page.locator('.total')).toHaveText('2');
    await expect(second.locator('.total')).toHaveText('3');
    await context.setOffline(false); await secondContext.setOffline(false);
    await expect(page.locator('.total')).toHaveText('5', { timeout: 30000 });
    await expect(second.locator('.total')).toHaveText('5', { timeout: 30000 });
    await expect(page.locator('#status')).toHaveText('All changes synced');
    await expect(second.locator('#status')).toHaveText('All changes synced');
  } finally { await secondContext.close(); }
});
