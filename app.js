import { totals, eventFields, FIXED_CATEGORIES, fixedCategoryTotal } from './model.mjs';

window.countBooted = true;
const $ = id => document.getElementById(id);
const el = (tag, text, className) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node; };
const button = (text, action, className) => { const b = el('button', text, className); b.type = 'button'; b.onclick = action; return b; };
let db, auth, user, categories = [], entries = [], unsubscribers = [], ready = false, pending = 0, fromCache = true, lastUndo = null, toastTimer;
let snapshots = { categories: null, entries: null };
let session = 0, preparing = false;
function error(err) { $('error').textContent = err.message || String(err); $('error').hidden = false; }
function clearError() { $('error').hidden = true; }
function watchWrite(promise, label = 'Change', onFailure) {
  const owner = session;
  promise.catch(err => { if (owner !== session) return; onFailure?.(); error(new Error(`${label} could not sync (${err.code || err.message}). Check your connection and Firebase rules before retrying.`)); });
}
const catRef = id => db.collection('users').doc(user.uid).collection('categories').doc(id);
const entryRef = id => db.collection('users').doc(user.uid).collection('entries').doc(id);
const nameOf = id => FIXED_CATEGORIES.find(c => c.id === id)?.name || categories.find(c => c.id === id)?.name || 'Archived category';
function updateStatus() {
  const message = !user ? '' : pending ? `${pending} change${pending === 1 ? '' : 's'} waiting to sync` : !ready ? (navigator.onLine ? 'Preparing your categories…' : 'Connect once to prepare your categories.') : !navigator.onLine ? 'Offline' : fromCache ? 'Connecting…' : '';
  $('status').textContent = message;
  $('status').hidden = !message;
  $('pending-dot').hidden = !user || !message;
  $('account-toggle').setAttribute('aria-label', message ? `Account: ${message}` : 'Account');
  document.documentElement.dataset.synced = String(!!user && ready && !fromCache && !pending && navigator.onLine);
}
function setAccountMenu(open, restoreFocus = false) {
  $('account-menu').hidden = !open;
  $('account-toggle').setAttribute('aria-expanded', String(open));
  if (open) $('sign-out').focus();
  else if (restoreFocus) $('account-toggle').focus();
}
function render() {
  updateStatus();
  $('counter').hidden = !user;
  $('welcome').hidden = !!user;
  if (!user) return;
  $('account').textContent = user.email || 'Signed in';
  $('account-initial').textContent = (user.displayName || user.email || 'Account').trim().charAt(0).toUpperCase();
  const sums = totals(entries);
  $('cards').replaceChildren();
  for (const category of FIXED_CATEGORIES) {
    const card = el('article', undefined, 'card');
    const title = el('h2', category.name);
    const controls = el('div', undefined, 'card-count');
    const total = el('span', String(fixedCategoryTotal(category, categories, sums)), 'total');
    const add = button('+', () => record(category.id), 'count-button');
    add.setAttribute('aria-label', `Count ${category.name}`); add.disabled = !ready;
    controls.append(total, add); card.append(title, controls); $('cards').append(card);
  }
  $('entries').replaceChildren();
  const recent = entries.filter(e => !e.voided).sort((a, b) => b.occurredAt.toMillis() - a.occurredAt.toMillis() || b.id.localeCompare(a.id)).slice(0, 30);
  for (const entry of recent) {
    const row = el('li');
    const label = el('div', `${nameOf(entry.categoryId)}${entry.subcategoryId ? ` / ${nameOf(entry.subcategoryId)}` : ''} · +${entry.quantity}`);
    label.append(el('small', `${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: entry.timeZone }).format(entry.occurredAt.toDate())} · ${entry.timeZone}${entry.pending ? ' · pending' : ''}`));
    row.append(label, button('Undo', () => undoEntry(entry.id))); $('entries').append(row);
  }
  if (!recent.length) $('entries').append(el('li', ready ? 'No entries yet.' : 'Loading saved entries…'));
}
async function prepareCategories() {
  if (preparing || !user || snapshots.categories?.metadata.fromCache || FIXED_CATEGORIES.every(c => categories.some(saved => saved.id === c.id))) return;
  preparing = true;
  const owner = session;
  const refs = FIXED_CATEGORIES.map(c => catRef(c.id));
  try {
    // One-time online setup. Transactions avoid duplicate creation or timestamp
    // conflicts when two devices initialize the same account concurrently.
    await db.runTransaction(async transaction => {
      const docs = await Promise.all(refs.map(ref => transaction.get(ref)));
      docs.forEach((doc, index) => {
        if (!doc.exists) transaction.set(refs[index], { name: FIXED_CATEGORIES[index].name, parentId: null, order: index, archived: false, createdAt: firebase.firestore.FieldValue.serverTimestamp() });
      });
    });
  } catch (err) {
    if (owner === session) error(new Error(`Could not prepare categories (${err.code || err.message}). Reconnect and reload to finish setup.`));
  } finally { if (owner === session) preparing = false; }
}
function record(categoryId, subcategoryId = null, quantity = 1, date = new Date()) {
  if (!ready) return;
  clearError();
  const data = eventFields(categoryId, subcategoryId, quantity, date);
  // A new random document ID per intentional action; Firestore retries this same write/ID.
  const ref = entryRef(crypto.randomUUID());
  watchWrite(ref.set({ ...data, occurredAt: firebase.firestore.Timestamp.fromDate(date), createdAt: firebase.firestore.FieldValue.serverTimestamp() }), 'Count', () => { if (lastUndo === ref.id) $('toast').hidden = true; });
  lastUndo = ref.id;
  $('toast').querySelector('span').textContent = `${nameOf(subcategoryId || categoryId)} +${quantity}`;
  $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 8000);
}
function undoEntry(id) {
  if (!ready) return;
  // Idempotent tombstone: concurrent undo actions cannot subtract twice.
  watchWrite(entryRef(id).update({ voided: true }), 'Undo');
  if (lastUndo === id) $('toast').hidden = true;
}
async function boot() {
  try {
    firebase.initializeApp(window.firebaseConfig);
    auth = firebase.auth(); db = firebase.firestore();
    db.settings({ cacheSizeBytes: firebase.firestore.CACHE_SIZE_UNLIMITED });
    // Explicitly fail closed if durable cache is unavailable, rather than silently counting in RAM.
    await db.enablePersistence({ synchronizeTabs: true });
    await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
    auth.onAuthStateChanged(current => {
      session++; unsubscribers.forEach(fn => fn()); unsubscribers = []; categories = []; entries = []; pending = 0; fromCache = true; ready = false;
      snapshots = { categories: null, entries: null }; user = current; preparing = false; setAccountMenu(false); $('toast').hidden = true; lastUndo = null;
      clearError(); render();
      if (!user) return;
      const owner = session;
      for (const kind of ['categories', 'entries']) {
        unsubscribers.push(db.collection('users').doc(user.uid).collection(kind).onSnapshot({ includeMetadataChanges: true }, snapshot => {
          if (owner !== session) return;
          snapshots[kind] = snapshot;
          const data = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id, pending: doc.metadata.hasPendingWrites }));
          if (kind === 'categories') categories = data; else entries = data;
          ready = !!snapshots.entries && FIXED_CATEGORIES.every(c => categories.some(saved => saved.id === c.id));
          pending = Object.values(snapshots).reduce((sum, s) => sum + (s?.docs.filter(d => d.metadata.hasPendingWrites).length || 0), 0);
          fromCache = Object.values(snapshots).some(s => !s || s.metadata.fromCache);
          render();
          if (kind === 'categories') prepareCategories();
        }, err => { if (owner !== session) return; ready = false; render(); error(new Error(`Cannot access your data (${err.code}). Verify the deployed Firestore rules, then reload.`)); }));
      }
    }, error);
    $('sign-in').onclick = async () => {
      clearError(); $('sign-in').disabled = true;
      try { await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); await navigator.storage?.persist?.(); }
      catch (err) { error(new Error(`Google sign-in failed (${err.code || err.message}). Allow pop-ups and try in Safari or Chrome while online.`)); }
      finally { $('sign-in').disabled = false; }
    };
    $('sign-out').onclick = async () => {
      if (!navigator.onLine || fromCache || pending) { error(new Error('Wait until all changes are synced before signing out.')); return; }
      try { await db.waitForPendingWrites(); await auth.signOut(); } catch (err) { error(err); }
    };
  } catch (err) {
    $('status').textContent = 'Storage unavailable';
    error(new Error(`Count needs persistent browser storage to save offline safely (${err.code || err.message}). Enable site storage, leave private browsing, and reload.`));
  }
}
$('account-toggle').onclick = () => setAccountMenu($('account-menu').hidden);
document.addEventListener('click', event => {
  if (!$('account-control').contains(event.target)) setAccountMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('account-menu').hidden) setAccountMenu(false, true);
});
document.addEventListener('focusin', event => {
  if (!$('account-control').contains(event.target)) setAccountMenu(false);
});
$('undo').onclick = () => lastUndo && undoEntry(lastUndo);
window.addEventListener('online', updateStatus); window.addEventListener('offline', updateStatus);
boot();
if ('serviceWorker' in navigator) {
  const failed = () => { document.documentElement.dataset.offlineReady = 'false'; $('offline-warning').textContent = 'Offline app download failed. Reconnect and reload before going offline.'; $('offline-warning').hidden = false; };
  document.documentElement.dataset.offlineReady = 'false';
  navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).then(registration => {
    if (registration.active) { document.documentElement.dataset.offlineReady = 'true'; return; }
    const worker = registration.installing || registration.waiting;
    if (!worker) { failed(); return; }
    const check = () => {
      if (worker.state === 'activated') document.documentElement.dataset.offlineReady = 'true';
      if (worker.state === 'redundant') failed();
    };
    worker.addEventListener('statechange', check); check();
  }).catch(failed);
} else { $('offline-warning').textContent = 'This browser cannot save the app for offline opening.'; $('offline-warning').hidden = false; }
