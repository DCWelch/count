import { test, expect } from '@playwright/test';

const synced = page => expect(page.locator('html')).toHaveAttribute('data-synced', 'true', { timeout: 30000 });
const total = page => page.locator('#card-count-coffee .total');
async function release(request, options) {
  const response = await request.post('http://127.0.0.1:4173/__test/release', { data: options });
  expect(response.ok()).toBe(true);
}
async function open(page) {
  await page.goto('./');
  await expect(page.getByRole('button', { name: 'Count Coffee', exact: true })).toBeEnabled();
  await synced(page);
  await expect(page.locator('html')).toHaveAttribute('data-offline-ready', 'true');
  await page.reload(); // Ensure this document is controlled by the installed shell.
  await expect(page.getByRole('button', { name: 'Count Coffee', exact: true })).toBeEnabled();
  await synced(page);
}
async function activateUpdate(page) {
  await page.evaluate(async () => {
    await new Promise(async (resolve, reject) => {
      const changed = () => resolve();
      navigator.serviceWorker.addEventListener('controllerchange', changed, { once: true });
      try { await (await navigator.serviceWorker.getRegistration()).update(); }
      catch (error) { navigator.serviceWorker.removeEventListener('controllerchange', changed); reject(error); }
    });
  });
}
test.afterEach(async ({ request }) => release(request, { tag: '' }));

test('a legacy v7 worker is replaced without closing all app windows', async ({ page, request }) => {
  await release(request, { tag: 'legacy', legacy: true });
  await open(page);
  await page.getByRole('button', { name: 'Count Coffee', exact: true }).click();
  await expect(total(page)).toHaveText('1'); await synced(page);
  await release(request, { tag: 'new' });
  await activateUpdate(page);
  // The legacy page has no reload handler. One reopen loads the fresh cached bundle.
  await expect(page.locator('html')).toHaveAttribute('data-test-release', 'legacy');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-test-release', 'new');
  await expect(total(page)).toHaveText('1');
  await expect(page.getByRole('button', { name: 'Count Coffee', exact: true })).toBeEnabled();
});

test('new releases wait for pending writes and drafts before reloading', async ({ page, request }) => {
  await release(request, { tag: 'before' }); await open(page);
  // Keep the shell online while Firestore queues a real persistent offline write.
  await page.evaluate(() => firebase.firestore().disableNetwork());
  await page.getByRole('button', { name: 'Count Coffee', exact: true }).click();
  await expect(total(page)).toHaveText('1');
  await page.getByRole('button', { name: 'Coffee subcategories', exact: true }).click();
  await page.locator('#children-count-coffee').getByRole('button', { name: 'Add subcategory' }).click();
  const draft = page.getByRole('textbox', { name: 'New Coffee subcategory' });
  await draft.fill('Keep this draft');
  await release(request, { tag: 'after' }); await activateUpdate(page);
  await expect(page.locator('html')).toHaveAttribute('data-update-ready', 'true');
  await page.waitForTimeout(2500);
  await expect(page.locator('html')).toHaveAttribute('data-test-release', 'before');
  await expect(draft).toHaveValue('Keep this draft');
  await page.evaluate(() => firebase.firestore().enableNetwork()); await synced(page);
  await page.waitForTimeout(2500);
  await expect(page.locator('html')).toHaveAttribute('data-test-release', 'before');
  await expect(draft).toHaveValue('Keep this draft');
  await page.locator('#children-count-coffee').getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-test-release', 'after', { timeout: 20000 });
  await expect(total(page)).toHaveText('1'); await synced(page);
  await page.waitForTimeout(2500);
  await expect(page.locator('html')).toHaveAttribute('data-test-release', 'after');
});

test('a failed release download keeps the previous offline shell usable', async ({ page, context, request }) => {
  await release(request, { tag: 'working' }); await open(page);
  await page.getByRole('button', { name: 'Count Coffee', exact: true }).click();
  await expect(total(page)).toHaveText('1'); await synced(page);
  await release(request, { tag: 'broken', failAsset: 'styles.css' });
  await page.locator('#navigation-toggle').click();
  await page.getByRole('button', { name: 'Check for updates' }).click();
  await expect(page.locator('#update-status')).toContainText('Could not download the update');
  await expect(page.locator('#update-status')).toBeHidden({ timeout: 7000 });
  await expect(page.locator('#app-update svg')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-offline-ready', 'true');
  await context.setOffline(true); await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-test-release', 'working');
  await expect(total(page)).toHaveText('1');
  await expect(page.getByRole('button', { name: 'Count Coffee', exact: true })).toBeEnabled();
});
