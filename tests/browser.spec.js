import { test, expect, chromium } from '@playwright/test';
import { mkdtemp, mkdir } from 'node:fs/promises';
import path from 'node:path';
test.beforeEach(async ({ page }) => {
  page.on('pageerror', err => console.error('Browser error:', err.message));
});

const coffeeTotal = page => page.locator('#card-count-coffee .total');
const synced = page => expect(page.locator('html')).toHaveAttribute('data-synced', 'true', { timeout: 30000 });
async function openHistory(page) {
  await page.locator('#navigation-toggle').click();
  await page.getByRole('button', { name: 'History', exact: true }).click();
  await expect(page.locator('#history-dialog')).toBeVisible();
}
const offlineReady = page => expect(page.locator('html')).toHaveAttribute('data-offline-ready', 'true');

test('fixed categories, centered menu, offline counting and undo', async ({ page, context }) => {
  const failures = []; page.on('pageerror', err => failures.push(err.message));
  await page.goto('./');
  await expect(page.locator('.category-name')).toHaveText(['Ice Cream', 'Coffee', 'Soda', 'Tea', 'Hot Cocoa']);
  await expect(page.locator('#pending-dot')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Your counts' })).toHaveCount(0);
  await expect(page.locator('#counter #entries')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Count Coffee', exact: true })).toBeEnabled();
  await expect(page.locator('select:visible')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Past entry|Manage categories/ })).toHaveCount(0);
  await expect(page.getByText('MAKE IT COUNT')).toHaveCount(0);
  await page.getByRole('button', { name: 'Count Coffee', exact: true }).click();
  await expect(page.locator('#children-count-coffee')).toBeHidden();
  await expect(page.locator('.count-feedback')).toHaveText('+1');
  await expect(page.locator('.count-feedback')).toHaveCount(0);
  await expect(coffeeTotal(page)).toHaveText('1');
  await synced(page); await offlineReady(page);
  await expect(page.locator('#navigation-panel')).toBeHidden();
  await page.locator('#navigation-toggle').click();
  await expect(page.getByRole('button', { name: 'Sign Out', exact: true })).toBeVisible();
  await expect(page.locator('#account-toggle')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Counts', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Stats', exact: true }).click();
  await expect(page.locator('#navigation-status')).toHaveText('Stats coming soon.');
  await page.screenshot({ path: 'test-results/menu-mobile.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: 'Counts', exact: true }).click();
  await expect(page.locator('#navigation-panel')).toBeHidden();
  const tabBounds = await page.locator('#navigation-toggle').boundingBox();
  expect(Math.abs(tabBounds.x + tabBounds.width / 2 - 195)).toBeLessThan(2);
  await page.locator('#navigation-toggle').click();

  await page.keyboard.press('Escape');
  await expect(page.locator('#navigation-panel')).toBeHidden();
  await expect(page.locator('#navigation-toggle')).toBeFocused();
  await context.setOffline(true);
  for (const name of ['Tea', 'Hot Cocoa']) await page.getByRole('button', { name: `Count ${name}`, exact: true }).click();
  await page.getByRole('button', { name: 'Count Coffee', exact: true }).click({ clickCount: 3 });
  await expect(coffeeTotal(page)).toHaveText('4');
  await expect(page.locator('#pending-dot')).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.reload();
  await expect(coffeeTotal(page)).toHaveText('4');
  await expect(page.locator('#card-count-tea .total')).toHaveText('1');
  await expect(page.locator('#card-count-hot-cocoa .total')).toHaveText('1');
  await openHistory(page);
  await page.locator('#entries button').first().click();
  await page.locator('#entry-edit').click();
  await page.locator('#entry-delete').click();
  await page.locator('#entry-delete-confirm').click();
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
  await page.locator('#navigation-toggle').click();
  await page.getByRole('button', { name: 'Sign Out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign In to Count', exact: true })).toBeVisible();
  expect(await page.locator('body').innerText()).toBe('Sign In to Count');
  const bounds = await page.locator('#sign-in').boundingBox();
  expect(Math.abs(bounds.x + bounds.width / 2 - 195)).toBeLessThan(2);
  expect(Math.abs(bounds.y + bounds.height / 2 - 422)).toBeLessThan(2);
  await page.screenshot({ path: 'test-results/sign-in-mobile.png', fullPage: true });
});

test('custom subcategories persist offline, roll up to their parent, and sync across devices', async ({ browser, page, context }) => {
  await page.goto('./');
  const root = page.getByRole('button', { name: 'Count Coffee', exact: true });
  await expect(root).toBeEnabled();
  await synced(page); await offlineReady(page);
  const secondContext = await browser.newContext({ storageState: await context.storageState({ indexedDB: true }) });
  try {
    const second = await secondContext.newPage();
    await second.goto('http://127.0.0.1:4173/count/');
    await expect(second.getByRole('button', { name: 'Count Coffee', exact: true })).toBeEnabled();
    await context.setOffline(true);
    // Clicking the card's padding also expands it, without counting.
    await page.locator('#card-count-coffee').click({ position: { x: 5, y: 5 } });
    await expect(coffeeTotal(page)).toHaveText('0');
    const panel = page.locator('#children-count-coffee');
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: 'Add subcategory', exact: true }).click();
    await page.getByRole('textbox', { name: 'New Coffee subcategory' }).fill('Matcha');
    await panel.getByRole('button', { name: 'Add', exact: true }).click();
    const matcha = panel.getByRole('button', { name: 'Count Matcha', exact: true });
    await matcha.click();
    await expect(panel.locator('.subcategory-edit')).toBeHidden();
    await expect(panel.locator('.subcategory-total')).toHaveText('1');
    await expect(coffeeTotal(page)).toHaveText('1');
    await root.click();
    await expect(panel).toBeVisible();
    await expect(coffeeTotal(page)).toHaveText('2');
    await expect(panel.locator('.subcategory-total')).toHaveText('1');
    // A draft must not be destroyed by incoming snapshot metadata updates.
    await panel.getByRole('button', { name: 'Add subcategory', exact: true }).click();
    await page.getByRole('textbox', { name: 'New Coffee subcategory' }).fill('Espresso');
    await root.click();
    await expect(page.getByRole('textbox', { name: 'New Coffee subcategory' })).toHaveValue('Espresso');
    await panel.getByRole('button', { name: 'Cancel' }).click();
    await page.waitForTimeout(500);
    await page.reload();
    await page.getByRole('button', { name: 'Coffee subcategories', exact: true }).click();
    await expect(panel.locator('.subcategory-name')).toHaveText('Matcha');
    await expect(panel.locator('.subcategory-total')).toHaveText('1');
    await expect(coffeeTotal(page)).toHaveText('3');
    // The sound is also available when the network is disabled.
    expect(await page.evaluate(async () => {
      const response = await fetch('./sounds/count-pop.wav');
      const ctx = new AudioContext();
      try { return (await ctx.decodeAudioData(await response.arrayBuffer())).duration; }
      finally { await ctx.close(); }
    })).toBeCloseTo(0.3, 1);
    await context.setOffline(false); await synced(page);
    await second.getByRole('button', { name: 'Coffee subcategories', exact: true }).click();
    await expect(second.locator('.subcategory-name')).toHaveText('Matcha');
    await expect(coffeeTotal(second)).toHaveText('3');
    await second.getByRole('button', { name: 'Count Matcha', exact: true }).click();
    await expect(coffeeTotal(page)).toHaveText('4');
    await expect(panel.locator('.subcategory-total')).toHaveText('2');
    await second.locator('#undo').click();
    await expect(coffeeTotal(page)).toHaveText('3');
    await expect(panel.locator('.subcategory-total')).toHaveText('1');
    await expect(page.locator('#error')).toBeHidden();
    const matchaRow = panel.locator('.subcategory-row').filter({ has: page.getByRole('button', { name: 'Count Matcha', exact: true }) });
    await expect(matchaRow).toBeVisible();
    const matchaRowId = await matchaRow.getAttribute('id');
    const stableMatchaRow = panel.locator(`#${matchaRowId}`);
    await stableMatchaRow.locator('.subcategory-total').click();
    await expect(stableMatchaRow.locator('.subcategory-edit input')).toHaveValue('Matcha');
    await expect(stableMatchaRow.getByRole('button', { name: 'Delete Matcha' })).toBeDisabled();
    await stableMatchaRow.locator('.subcategory-edit input').fill('Green Tea');
    await stableMatchaRow.locator('.subcategory-total').click();
    await expect(stableMatchaRow.locator('.subcategory-edit input')).toHaveValue('Green Tea');
    await expect(stableMatchaRow.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
    await expect(stableMatchaRow.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0);
    await page.locator('#navigation-toggle').focus();
    await expect(stableMatchaRow.locator('.subcategory-name')).toHaveText('Green Tea');
    await synced(page); await synced(second);
    await expect(second.locator('.subcategory-row').filter({ has: second.getByRole('button', { name: 'Count Green Tea', exact: true }) }).locator('.subcategory-name')).toHaveText('Green Tea');
    // An untouched edit must not write the old name over a remote rename.
    await stableMatchaRow.locator('.subcategory-name').click();
    const remoteRow = second.locator('.subcategory-row').filter({ has: second.getByRole('button', { name: 'Count Green Tea', exact: true }) });
    await remoteRow.locator('.subcategory-name').click();
    await remoteRow.locator('input').fill('Sencha');
    await second.locator('#navigation-toggle').focus();
    await expect(stableMatchaRow.locator('.subcategory-name')).toHaveText('Sencha');
    await page.locator('#navigation-toggle').focus();
    await expect(stableMatchaRow.locator('.subcategory-name')).toHaveText('Sencha');
    await stableMatchaRow.locator('.subcategory-name').click();
    await stableMatchaRow.locator('input').fill('Discard this draft');
    await stableMatchaRow.locator('input').press('Escape');
    await expect(stableMatchaRow.locator('.subcategory-name')).toHaveText('Sencha');
    await context.setOffline(true);
    await stableMatchaRow.locator('.subcategory-name').click();
    await stableMatchaRow.locator('input').fill('Offline tea');
    await page.locator('#navigation-toggle').focus();
    await expect(stableMatchaRow.locator('.subcategory-name')).toHaveText('Offline tea');
    await context.setOffline(false); await synced(page);
    await expect(second.locator(`#${matchaRowId} .subcategory-name`)).toHaveText('Offline tea');

    await panel.getByRole('button', { name: 'Add subcategory', exact: true }).click();
    await page.getByRole('textbox', { name: 'New Coffee subcategory' }).fill('Temporary');
    await panel.getByRole('button', { name: 'Add', exact: true }).click();
    const temporaryRow = panel.locator('.subcategory-row').filter({ has: page.getByRole('button', { name: 'Count Temporary', exact: true }) });
    await expect(temporaryRow).toBeVisible();
    const temporaryRowId = await temporaryRow.getAttribute('id');
    const stableTemporaryRow = panel.locator(`#${temporaryRowId}`);
    await stableMatchaRow.locator('.subcategory-name').click();
    await stableMatchaRow.locator('input').fill('Temporary');
    await page.locator('#navigation-toggle').focus();
    await expect(stableMatchaRow.locator('.subcategory-name')).toHaveText('Offline tea');
    await expect(page.locator('#error')).toContainText('already exists');
    await stableMatchaRow.locator('.subcategory-name').click();
    await stableMatchaRow.locator('input').fill('   ');
    await page.locator('#navigation-toggle').focus();
    await expect(stableMatchaRow.locator('.subcategory-name')).toHaveText('Offline tea');
    await expect(page.locator('#error')).toBeHidden();
    await stableTemporaryRow.locator('.subcategory-name').click();
    await page.screenshot({ path: 'test-results/subcategory-edit-mobile.png', fullPage: true });
    await stableTemporaryRow.locator('input').fill('Do not save this before deletion');
    const deleteTemporary = stableTemporaryRow.getByRole('button', { name: 'Delete Temporary' });
    await expect(deleteTemporary).toBeEnabled();
    await deleteTemporary.click();
    await expect(stableTemporaryRow).toHaveCount(0);
    await synced(page); await synced(second);
    await expect(second.getByRole('button', { name: 'Count Temporary', exact: true })).toHaveCount(0);
    const archived = await page.evaluate(async id => await window.countTest.category(id.replace('subcategory-', '')), temporaryRowId);
    expect(archived.archived).toBe(true); expect(archived.name).toBe('Temporary');
    const dimensions = await root.evaluate(b => {
      const a = b.getBoundingClientRect(), p = b.querySelector('.plus-icon').getBoundingClientRect();
      return { x: p.x + p.width / 2 - a.x - a.width / 2, y: p.y + p.height / 2 - a.y - a.height / 2 };
    });
    expect(Math.abs(dimensions.x)).toBeLessThan(1); expect(Math.abs(dimensions.y)).toBeLessThan(1);
    await page.screenshot({ path: 'test-results/subcategories-mobile.png', fullPage: true });
  } finally { await secondContext.close(); }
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
    browserContext = await chromium.launchPersistentContext(profile, { headless: true, channel: 'chromium', offline: true, isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36' });
    tab = await browserContext.newPage();
    const externalSignInRequests = [];
    tab.on('request', request => { if (/apis\.google\.com|firebaseapp\.com\/.*auth|gstatic\.com\/firebasejs/.test(request.url())) externalSignInRequests.push(request.url()); });
    await tab.goto('http://127.0.0.1:4173/count/');
    await expect(coffeeTotal(tab)).toHaveText('1', { timeout: 5000 });
    expect(externalSignInRequests).toEqual([]);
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


test('category visibility persists offline and syncs without losing counts or children', async ({ browser, page, context }) => {
  await page.goto('./');
  await synced(page); await offlineReady(page);
  await page.getByRole('button', { name: 'Coffee subcategories', exact: true }).click();
  const children = page.locator('#children-count-coffee');
  await children.getByRole('button', { name: 'Add subcategory', exact: true }).click();
  await children.getByRole('textbox').fill('Latte');
  await children.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Count Latte', exact: true }).click();
  await synced(page);
  const secondContext = await browser.newContext({ storageState: await context.storageState({ indexedDB: true }) });
  const second = await secondContext.newPage();
  try {
    await second.goto('./'); await synced(second);
    await context.setOffline(true);
    const openEditor = async () => {
      await page.locator('#navigation-toggle').click();
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
    };
    await openEditor();
    await page.getByRole('button', { name: 'Remove Coffee', exact: true }).click();
    await expect(page.locator('#card-count-coffee')).toBeHidden();
    await expect(page.locator('#option-count-coffee')).toHaveClass(/is-removed/);
    await expect(page.getByRole('button', { name: 'Add Coffee', exact: true })).toBeEnabled();
    await page.screenshot({ path: 'test-results/category-editor-mobile.png', fullPage: true });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.locator('#navigation-toggle')).toBeFocused();
    await page.reload();
    await expect(page.locator('#card-count-tea')).toBeVisible();
    await expect(page.locator('#card-count-coffee')).toBeHidden();
    await context.setOffline(false); await synced(page);
    await expect(second.locator('#card-count-coffee')).toBeHidden();
    await openEditor();
    await page.getByRole('button', { name: 'Add Coffee', exact: true }).click();
    await page.getByRole('button', { name: 'Close category editor', exact: true }).click();
    await expect(coffeeTotal(page)).toHaveText('1');
    await page.getByRole('button', { name: 'Coffee subcategories', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Count Latte', exact: true })).toBeVisible();
    await expect(page.locator('#children-count-coffee .subcategory-total')).toHaveText('1');
    await synced(page);
    await expect(second.locator('#card-count-coffee')).toBeVisible();
    await openEditor();
    for (const name of ['Ice Cream', 'Coffee', 'Soda', 'Tea', 'Hot Cocoa']) {
      await page.getByRole('button', { name: `Remove ${name}`, exact: true }).click();
    }
    await page.getByRole('button', { name: 'Close category editor', exact: true }).click();
    await expect(page.locator('#cards .card:visible')).toHaveCount(0);
    await page.getByRole('button', { name: 'Choose categories', exact: true }).click();
    await page.getByRole('button', { name: 'Add Tea', exact: true }).click();
    await page.getByRole('button', { name: 'Close category editor', exact: true }).click();
    await expect(page.locator('#card-count-tea')).toBeVisible();
    await expect(page.locator('#empty-categories')).toBeHidden();
    await expect(page.locator('#error')).toBeHidden();
  } finally { await secondContext.close(); }
});


test('history details edit offline, preserve drafts, move totals, and delete safely', async ({ browser, page, context }) => {
  await page.goto('./'); await synced(page); await offlineReady(page);
  await page.getByRole('button', { name: 'Tea subcategories', exact: true }).click();
  await page.locator('#children-count-tea .add-subcategory').click();
  await page.getByRole('textbox', { name: 'New Tea subcategory' }).fill('Green');
  await page.locator('#children-count-tea .subcategory-form').getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Count Coffee', exact: true }).click(); await synced(page);
  const secondContext = await browser.newContext({ storageState: await context.storageState({ indexedDB: true }) });
  const second = await secondContext.newPage();
  try {
    await second.goto('./'); await synced(second);
    await openHistory(page);
    await expect(page.locator('#entries').getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0);
    await page.locator('.history-entry').first().click();
    await expect(page.locator('#entry-details')).toContainText('Coffee');
    await expect(page.locator('#entry-delete')).toBeHidden();
    await page.screenshot({ path: 'test-results/entry-details-mobile.png', fullPage: true });
    const detailsBounds = await page.locator('#entry-details').boundingBox();
    expect(Math.abs(detailsBounds.x + detailsBounds.width / 2 - 195)).toBeLessThan(2);
    await page.locator('#entry-edit').click();
    await expect(page.locator('#entry-quantity, #entry-zone')).toHaveCount(0);
    await page.locator('#entry-date').fill('2024-01-02T12:30');
    await page.locator('#entry-cancel').click();
    await expect(coffeeTotal(page)).toHaveText('1');
    await page.locator('#entry-edit').click();
    await context.setOffline(true);
    await page.locator('#entry-category').selectOption('count-tea');
    await page.locator('#entry-subcategory').selectOption({ label: 'Green' });
    await page.locator('#entry-date').fill('2025-01-02T12:30');
    await page.screenshot({ path: 'test-results/entry-editor-mobile.png', fullPage: true });
    await page.locator('#entry-form').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(coffeeTotal(page)).toHaveText('0');
    await expect(page.locator('#card-count-tea .total')).toHaveText('1');
    await page.reload();
    await expect(page.locator('#card-count-tea .total')).toHaveText('1');
    await context.setOffline(false); await synced(page);
    await expect(second.locator('#card-count-tea .total')).toHaveText('1');
    await openHistory(page);
    await page.locator('.history-entry').first().click();
    await expect(page.locator('#entry-details')).toContainText('Green');
    await expect(page.locator('#entry-details')).toContainText('2025');
    await page.locator('#entry-edit').click();
    await page.locator('#entry-date').fill('2024-01-02T12:30');
    await openHistory(second);
    await second.locator('.history-entry').first().click();
    await second.locator('#entry-edit').click();
    await second.locator('#entry-date').fill('2023-01-02T12:30');
    await second.locator('#entry-form').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#entry-error')).toContainText('changed on another device');
    await expect(page.locator('#entry-date')).toHaveValue('2024-01-02T12:30');
    await page.locator('#entry-form').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#entry-dialog')).toBeVisible();
    await page.locator('#entry-cancel').click();
    await expect(page.locator('#entry-details')).toContainText('2023');
    await page.locator('#entry-edit').click();
    const deleteBounds = await page.locator('#entry-delete').boundingBox();
    const saveBounds = await page.locator('#entry-form button[type=submit]').boundingBox();
    expect(Math.abs(deleteBounds.width - saveBounds.width)).toBeLessThan(1);
    await page.locator('#entry-delete').click();
    await expect(page.locator('#entry-delete-confirmation')).toBeVisible();
    await expect(page.locator('#entry-delete-cancel')).toBeFocused();
    await expect(page.locator('#card-count-tea .total')).toHaveText('1');
    await page.locator('#entry-delete-cancel').click();
    await expect(page.locator('#entry-delete-confirmation')).toBeHidden();
    await expect(page.locator('#entry-form')).toBeVisible();
    await page.locator('#entry-delete').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('#entry-delete-confirmation')).toBeHidden();
    await expect(page.locator('#entry-form')).toBeVisible();
    await page.locator('#entry-delete').click();
    await page.screenshot({ path: 'test-results/delete-confirmation-mobile.png', fullPage: true });
    await page.locator('#entry-delete-confirm').click();
    await expect(page.locator('#card-count-tea .total')).toHaveText('0');
    await synced(page);
    await expect(second.locator('#card-count-tea .total')).toHaveText('0');
    await expect(page.locator('.history-entry')).toHaveCount(0);
    await expect(page.locator('#error')).toBeHidden();
  } finally { await secondContext.close(); }
});


test('custom main categories and their children persist offline and sync', async ({ browser, page, context }) => {
  await page.goto('./'); await synced(page); await offlineReady(page);
  const secondContext = await browser.newContext({ storageState: await context.storageState({ indexedDB: true }) });
  const second = await secondContext.newPage();
  try {
    await second.goto('./'); await synced(second);
    await context.setOffline(true);
    await page.locator('#navigation-toggle').click();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('button', { name: 'Add category', exact: true }).click();
    await page.getByRole('textbox', { name: 'New category name' }).fill(' coffee ');
    await page.locator('#category-form button[type=submit]').click();
    await expect(page.locator('#category-name')).toHaveJSProperty('validationMessage', 'That category already exists. You can restore hidden categories above.');
    await page.locator('#category-name').fill('Books');
    await page.locator('#category-form button[type=submit]').click();
    await expect(page.locator('#category-options .category-option-name')).toHaveText(['Ice Cream', 'Coffee', 'Soda', 'Tea', 'Hot Cocoa', 'Books']);
    await page.locator('#close-category-editor').click();
    const books = page.locator('.card').filter({ has: page.getByRole('button', { name: 'Books subcategories', exact: true }) });
    await page.getByRole('button', { name: 'Count Books', exact: true }).click();
    await page.getByRole('button', { name: 'Books subcategories', exact: true }).click();
    await books.getByRole('button', { name: 'Add subcategory', exact: true }).click();
    await books.getByRole('textbox').fill('Fiction');
    await books.locator('.subcategory-form button[type=submit]').click();
    await page.getByRole('button', { name: 'Count Fiction', exact: true }).click();
    await expect(books.locator('.total')).toHaveText('2');
    await page.reload(); await expect(books.locator('.total')).toHaveText('2');
    await context.setOffline(false); await synced(page);
    const remoteBooks = second.locator('.card').filter({ has: second.getByRole('button', { name: 'Books subcategories', exact: true }) });
    await expect(remoteBooks.locator('.total')).toHaveText('2');
    await page.locator('#navigation-toggle').click();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('button', { name: 'Edit Books category', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Delete Books category', exact: true })).toBeDisabled();
    await page.getByRole('textbox', { name: 'Rename Books category', exact: true }).fill('Reading');
    await page.getByRole('textbox', { name: 'Rename Books category', exact: true }).press('Enter');
    await synced(page);
    await expect(second.getByRole('button', { name: 'Reading subcategories', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Edit Reading category', exact: true }).click();
    await page.getByRole('textbox', { name: 'Rename Reading category', exact: true }).fill('Books');
    await page.locator('#close-category-editor').click();
    await expect(page.getByRole('button', { name: 'Books subcategories', exact: true })).toBeVisible();

    await page.locator('#navigation-toggle').click();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('button', { name: 'Remove Books', exact: true }).click();
    await expect(books).toBeHidden();
    await page.getByRole('button', { name: 'Add Books', exact: true }).click();
    await page.locator('#close-category-editor').click();
    await expect(books.locator('.total')).toHaveText('2');
    await openHistory(page);
    await page.screenshot({ path: 'test-results/history-mobile.png', fullPage: true });
    await page.locator('.history-entry').first().click();
    await expect(page.locator('#entry-details')).toContainText('Fiction');
    await page.locator('#entry-close').click();
    await expect(page.locator('#history-dialog')).toBeVisible();
    await expect(page.locator('body')).toHaveClass(/editing-categories/);
    await page.locator('#history-close').click();
    await expect(page.locator('body')).not.toHaveClass(/editing-categories/);
    await expect(page.locator('#navigation-toggle')).toBeFocused();
    await expect(page.locator('#error')).toBeHidden();
  } finally { await secondContext.close(); }
});


test('empty custom categories rename and delete offline without returning to the picker', async ({ page, context }) => {
  await page.goto('./'); await synced(page); await offlineReady(page);
  await context.setOffline(true);
  await page.locator('#navigation-toggle').click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.locator('#add-category').click();
  await page.locator('#category-name').fill('Journal');
  await page.locator('#category-form button[type=submit]').click();
  await page.getByRole('button', { name: 'Edit Journal category', exact: true }).click();
  await page.getByRole('textbox', { name: 'Rename Journal category', exact: true }).fill('Discard');
  await page.getByRole('textbox', { name: 'Rename Journal category', exact: true }).press('Escape');
  await expect(page.getByRole('button', { name: 'Edit Journal category', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit Journal category', exact: true }).click();
  await page.getByRole('textbox', { name: 'Rename Journal category', exact: true }).fill('Coffee');
  await page.getByRole('textbox', { name: 'Rename Journal category', exact: true }).press('Enter');
  await expect(page.locator('#category-editor-error')).toContainText('already exists');
  await page.getByRole('button', { name: 'Edit Journal category', exact: true }).click();
  await page.getByRole('textbox', { name: 'Rename Journal category', exact: true }).fill('Notes');
  await page.getByRole('textbox', { name: 'Rename Journal category', exact: true }).press('Enter');
  await page.locator('#close-category-editor').click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Count Notes', exact: true })).toBeVisible();
  await page.locator('#navigation-toggle').click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const row = page.locator('.category-option').filter({ has: page.getByRole('button', { name: 'Edit Notes category', exact: true }) });
  await row.click({ position: { x: 8, y: 8 } });
  await expect(page.getByRole('textbox', { name: 'Rename Notes category', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/custom-category-edit-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Delete Notes category', exact: true }).click();
  await expect(page.locator('#category-options .category-option-name')).toHaveText(['Ice Cream', 'Coffee', 'Soda', 'Tea', 'Hot Cocoa']);
  await page.locator('#close-category-editor').click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Count Tea', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Count Notes', exact: true })).toHaveCount(0);
  await context.setOffline(false); await synced(page);
  await page.locator('#navigation-toggle').click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('#category-options .category-option-name')).toHaveCount(5);
  await expect(page.locator('#error')).toBeHidden();
});
