// Installed PWAs often resume an existing window instead of navigating again.
// Check on foreground/reconnection as well as on initial startup.
export function startAppUpdates({ canReload }) {
  const button = document.getElementById('app-update');
  const note = document.getElementById('update-status');
  const warning = document.getElementById('offline-warning');
  const state = document.documentElement.dataset;
  let registration, updateAvailable = false, reloading = false;
  let hadController = !!navigator.serviceWorker?.controller;
  let lastInteraction = Date.now(), lastCheck = 0, checkPromise, reloadTimer, reportTimer;
  const report = text => {
    if (note.textContent === text && !note.hidden) return;
    clearTimeout(reportTimer);
    note.textContent = text; note.hidden = !text;
    if (text) reportTimer = setTimeout(() => { note.hidden = true; note.textContent = ''; }, 5000);
  };
  const failed = () => {
    if (registration?.active) {
      report('Could not download the update. Your current version is still available offline.');
      return;
    }
    state.offlineReady = 'false';
    warning.textContent = 'Offline app download failed. Reconnect and reload before going offline.';
    warning.hidden = false;
  };
  function reloadWhenSafe() {
    if (!updateAvailable || reloading || document.visibilityState !== 'visible') return;
    if (Date.now() - lastInteraction < 2000 || !canReload()) return;
    reloading = true;
    clearInterval(reloadTimer);
    location.reload();
  }
  function changedController() {
    if (!hadController) { hadController = true; state.offlineReady = 'true'; return; }
    updateAvailable = true;
    state.updateReady = 'true';
    button.setAttribute('aria-label', 'Update app');
    button.title = 'Update app';
    report('Update ready. It will load after editing and syncing finish.');
    reloadTimer ||= setInterval(reloadWhenSafe, 500);
    reloadWhenSafe();
  }
  function watch(worker) {
    if (!worker) return;
    const inspect = () => {
      if (worker.state === 'installed') worker.postMessage({ type: 'SKIP_WAITING' });
      if (worker.state === 'activated') state.offlineReady = 'true';
      if (worker.state === 'redundant') failed();
    };
    worker.addEventListener('statechange', inspect);
    inspect();
  }
  async function check(manual = false) {
    if (updateAvailable) {
      if (manual) {
        lastInteraction = 0;
        if (!canReload()) report('Finish editing and let your changes sync before updating.');
        reloadWhenSafe();
      }
      return;
    }
    if (!registration || checkPromise) return;
    if (!navigator.onLine) { if (manual) report('Connect to the internet to check for updates.'); return; }
    if (!manual && Date.now() - lastCheck < 60000) return;
    lastCheck = Date.now();
    if (manual) { button.disabled = true; report('Checking for updates…'); }
    checkPromise = registration.update();
    try {
      await checkPromise;
      if (registration.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' });
      if (manual && !updateAvailable) report(registration.installing || registration.waiting ? 'Downloading update…' : 'No update available.');
    } catch { if (manual) report('Could not check for updates. Try again when connected.'); }
    finally { checkPromise = null; button.disabled = false; }
  }
  if (!('serviceWorker' in navigator)) {
    button.hidden = true;
    warning.textContent = 'This browser cannot save the app for offline opening.';
    warning.hidden = false;
    return;
  }
  state.offlineReady = 'false';
  button.onclick = () => check(true);
  navigator.serviceWorker.addEventListener('controllerchange', changedController);
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => { lastInteraction = Date.now(); }, { passive: true });
  navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).then(result => {
    registration = result;
    if (registration.active) state.offlineReady = 'true';
    registration.addEventListener('updatefound', () => watch(registration.installing));
    watch(registration.installing || registration.waiting);
    check();
  }).catch(async () => {
    // An offline registration check can fail even though an installed shell is usable.
    registration = await navigator.serviceWorker.getRegistration('./').catch(() => null);
    if (registration?.active) state.offlineReady = 'true';
    else failed();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { check(); reloadWhenSafe(); } });
  window.addEventListener('pageshow', () => check());
  window.addEventListener('online', () => { lastCheck = 0; check(); });
  setInterval(() => { if (document.visibilityState === 'visible') check(); }, 60000);
}
