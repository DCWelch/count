import { test, expect } from '@playwright/test';

test('an existing compat login and queued count migrate to offline mobile startup', async ({ page, context }) => {
  await page.goto('./tests/fixtures/legacy-setup.html');
  const oldUid = await page.evaluate(() => window.legacyReady);
  await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36' }));
  await context.setOffline(true);
  await page.goto('./');
  await expect(page.locator('#card-count-coffee .total')).toHaveText('1', { timeout: 5000 });
  await expect(page.getByRole('button', { name: 'Count Coffee', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Count Coffee', exact: true }).click();
  await expect(page.locator('#card-count-coffee .total')).toHaveText('2');
  await page.reload();
  await expect(page.locator('#card-count-coffee .total')).toHaveText('2');
  await context.setOffline(false);
  await expect(page.locator('html')).toHaveAttribute('data-synced', 'true', { timeout: 30000 });
  expect(await page.evaluate(() => window.countTest.uid())).toBe(oldUid);
});

test('a stalled startup shows feedback instead of leaving a blank screen', async ({ page }) => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route('**/vendor/firebase-auth.js', async route => { await pending; await route.continue(); });
  try {
    await page.goto('./', { waitUntil: 'commit' });
    await expect(page.locator('#startup-status')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('#startup-status')).toContainText('Opening saved counts');
  } finally { release(); }
  await expect(page.getByRole('button', { name: 'Count Coffee', exact: true })).toBeEnabled();
  await expect(page.locator('#startup-status')).toBeHidden();
});


test('startup never paints default categories or zero totals before restoring saved data', async ({ browser, page, context }) => {
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('data-synced', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-offline-ready', 'true');
  await page.getByRole('button', { name: 'Count Coffee', exact: true }).click();
  await page.getByRole('button', { name: 'Count Coffee', exact: true }).click();
  await page.locator('#navigation-toggle').click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Remove Tea', exact: true }).click();
  await page.locator('#close-category-editor').click();
  await expect(page.locator('html')).toHaveAttribute('data-synced', 'true');
  const observePaints = () => {
    window.countPaints = [];
    const capture = () => {
      const counter = document.getElementById('counter');
      if (!counter || counter.hidden) return;
      const cards = [...document.querySelectorAll('#cards .card')].filter(card => !card.hidden);
      window.countPaints.push(cards.map(card => ({ name: card.querySelector('.category-name').textContent, total: card.querySelector('.total').textContent })));
    };
    new MutationObserver(capture).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  };
  await page.addInitScript(observePaints);
  const expected = [{ name: 'Ice Cream', total: '0' }, { name: 'Coffee', total: '2' }, { name: 'Soda', total: '0' }, { name: 'Hot Cocoa', total: '0' }];
  for (const offline of [true, false]) {
    await context.setOffline(offline);
    await page.reload();
    await expect(page.locator('#counter')).toBeVisible();
    await expect(page.locator('#card-count-coffee .total')).toHaveText('2');
    await expect(page.locator('#card-count-tea')).toBeHidden();
    const paints = await page.evaluate(() => window.countPaints);
    expect(paints.length).toBeGreaterThan(0);
    for (const paint of paints) expect(paint).toEqual(expected);
  }
  // A new device has the login but no Firestore cache. Don't show cached zeros
  // while one collection has arrived from the server and the other has not.
  const state = await context.storageState({ indexedDB: true });
  for (const origin of state.origins) origin.indexedDB = (origin.indexedDB || []).filter(db => db.name === 'firebaseLocalStorageDb');
  const fresh = await browser.newContext({ storageState: state });
  try {
    await fresh.addInitScript(observePaints);
    const tab = await fresh.newPage();
    await tab.goto('./');
    await expect(tab.locator('#counter')).toBeVisible();
    const paints = await tab.evaluate(() => window.countPaints);
    expect(paints.length).toBeGreaterThan(0);
    for (const paint of paints) expect(paint).toEqual(expected);
  } finally { await fresh.close(); }

});
