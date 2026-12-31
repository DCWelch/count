import { totals, ordered, localInput, parseLocalInput, eventFields, inPeriod } from './model.mjs';

window.countBooted = true;
const $ = id => document.getElementById(id);
const el = (tag, text, className) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node; };
const button = (text, action, className) => { const b = el('button', text, className); b.type = 'button'; b.onclick = action; return b; };
let db, auth, user, categories = [], entries = [], unsubscribers = [], ready = false, pending = 0, fromCache = true, lastUndo = null, toastTimer;
let snapshots = { categories: null, entries: null };
let session = 0;
function error(err) { $('error').textContent = err.message || String(err); $('error').hidden = false; }
function clearError() { $('error').hidden = true; }
function watchWrite(promise, label = 'Change', onFailure) {
  const owner = session;
  promise.catch(err => { if (owner !== session) return; onFailure?.(); error(new Error(`${label} could not sync (${err.code || err.message}). Check your connection and Firebase rules before retrying.`)); });
}
const catRef = id => db.collection('users').doc(user.uid).collection('categories').doc(id);
const entryRef = id => db.collection('users').doc(user.uid).collection('entries').doc(id);
const nameOf = id => categories.find(c => c.id === id)?.name || 'Archived category';
function updateStatus() {
  $('status').textContent = !user ? (navigator.onLine ? 'A little, every day.' : 'Offline') : pending ? `${pending} change${pending === 1 ? '' : 's'} waiting to sync` : !navigator.onLine ? 'Offline · saved on this device' : fromCache ? 'Connecting · showing saved data' : 'All changes synced';
}
function render() {
  updateStatus();
  $('counter').hidden = !user;
  $('welcome').hidden = !!user;
  if (!user) return;
  $('account').textContent = user.email || 'Signed in';
  const selected = $('year').value;
  const years = [...new Set([String(new Date().getFullYear()), ...entries.map(e => e.localDate.slice(0, 4))])].sort().reverse();
  $('year').replaceChildren(new Option('All time', 'all'), ...years.map(y => new Option(y, y)));
  $('year').value = selected === 'all' || years.includes(selected) ? selected : 'all';
  const sums = totals(entries, $('year').value);
  $('cards').replaceChildren();
  const roots = ordered(categories);
  $('empty').hidden = !ready || roots.length > 0;
  for (const category of roots) {
    const card = el('article', undefined, 'card');
    const info = el('div'); info.append(el('h2', category.name));
    // Include archived children with historical totals, but never offer them for a new count.
    const children = ordered(categories, category.id, true).filter(c => !c.archived || sums.get(c.id));
    if (children.length) info.append(el('div', children.map(c => `${c.name}${c.archived ? ' (archived)' : ''} ${sums.get(c.id) || 0}`).join(' · '), 'breakdown'));
    const controls = el('div', undefined, 'card-count');
    const total = el('span', String(sums.get(category.id) || 0), 'total');
    const add = button('+', () => chooseCount(category), 'count-button');
    add.setAttribute('aria-label', `Count ${category.name}`); add.disabled = !ready;
    controls.append(total, add); card.append(info, controls); $('cards').append(card);
  }
  $('retrospective').disabled = !ready || !roots.length;
  $('manage').disabled = !ready;
  $('entries').replaceChildren();
  const recent = entries.filter(e => !e.voided && inPeriod(e, $('year').value)).sort((a, b) => b.occurredAt.toMillis() - a.occurredAt.toMillis() || b.id.localeCompare(a.id)).slice(0, 30);
  for (const entry of recent) {
    const row = el('li');
    const label = el('div', `${nameOf(entry.categoryId)}${entry.subcategoryId ? ` / ${nameOf(entry.subcategoryId)}` : ''} · +${entry.quantity}`);
    label.append(el('small', `${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: entry.timeZone }).format(entry.occurredAt.toDate())} · ${entry.timeZone}${entry.pending ? ' · pending' : ''}`));
    row.append(label, button('Undo', () => undoEntry(entry.id))); $('entries').append(row);
  }
  if (!recent.length) $('entries').append(el('li', ready ? 'No entries in this period yet.' : 'Loading saved entries…'));
}
function modal(title) {
  $('dialog-title').textContent = title; $('dialog-body').replaceChildren(); $('dialog-form').onsubmit = e => e.preventDefault();
  if (!$('dialog').open) $('dialog').showModal();
  return $('dialog-body');
}
function field(body, label, input) { const wrapper = el('label', undefined, 'field'); wrapper.append(el('span', label), input); body.append(wrapper); return input; }
function chooseCount(category) {
  const children = ordered(categories, category.id);
  if (!children.length) { record(category.id); return; }
  const body = modal(`Count ${category.name}`);
  body.append(button(`Just ${category.name}`, () => { record(category.id); $('dialog').close(); }, 'choice'));
  for (const child of children) body.append(button(child.name, () => { record(category.id, child.id); $('dialog').close(); }, 'choice'));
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
function pastEntry() {
  const body = modal('Add a past entry');
  const category = field(body, 'Category', el('select'));
  ordered(categories).forEach(c => category.add(new Option(c.name, c.id)));
  const sub = field(body, 'Subcategory (optional)', el('select'));
  function fillSub() { sub.replaceChildren(new Option('None', '')); ordered(categories, category.value).forEach(c => sub.add(new Option(c.name, c.id))); }
  category.onchange = fillSub; fillSub();
  const date = el('input'); date.type = 'datetime-local'; date.required = true; date.value = localInput(); field(body, 'When', date);
  body.append(el('p', `Time zone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}. For a repeated daylight-saving hour, the earlier occurrence is used.`, 'fine'));
  const quantity = el('input'); quantity.type = 'number'; quantity.min = '1'; quantity.max = '9999'; quantity.step = '1'; quantity.value = '1'; quantity.required = true; field(body, 'Quantity', quantity);
  const submit = el('button', 'Add entry', 'primary'); submit.type = 'submit'; body.append(submit);
  $('dialog-form').onsubmit = e => { e.preventDefault(); try { record(category.value, sub.value || null, Number(quantity.value), parseLocalInput(date.value)); $('dialog').close(); } catch (err) { date.setCustomValidity(err.message); date.reportValidity(); } };
  date.oninput = () => date.setCustomValidity(''); quantity.oninput = () => date.setCustomValidity('');
}
function editCategory(category = null, parentId = null) {
  const body = modal(category ? 'Rename category' : parentId ? 'Add subcategory' : 'Add category');
  const input = el('input'); input.required = true; input.maxLength = 60; input.value = category?.name || ''; field(body, 'Name', input);
  const save = el('button', 'Save', 'primary'); save.type = 'submit'; body.append(save);
  $('dialog-form').onsubmit = e => {
    e.preventDefault(); const name = input.value.trim(); if (!name) { input.setCustomValidity('Enter a name.'); input.reportValidity(); return; }
    if (category) watchWrite(catRef(category.id).update({ name }), 'Rename');
    else {
      const siblings = ordered(categories, parentId, true);
      watchWrite(catRef(crypto.randomUUID()).set({ name, parentId, archived: false, order: Math.max(-1, ...siblings.map(c => c.order)) + 1, createdAt: firebase.firestore.FieldValue.serverTimestamp() }), 'Category');
    }
    $('dialog').close();
  };
  input.oninput = () => input.setCustomValidity(''); input.focus();
}
function moveCategory(category, direction) {
  const siblings = ordered(categories, category.parentId, true);
  const index = siblings.findIndex(c => c.id === category.id), target = index + direction;
  if (target < 0 || target >= siblings.length) return;
  [siblings[index], siblings[target]] = [siblings[target], siblings[index]];
  const batch = db.batch(); siblings.forEach((c, i) => batch.update(catRef(c.id), { order: i }));
  watchWrite(batch.commit(), 'Reorder');
}
function manageCategories() {
  const body = modal('Your categories');
  body.append(button('＋ Add category', () => editCategory(), 'primary'));
  body.append(el('p', 'Archiving hides a category from counting. Its entries and totals are kept. Restore it here at any time.', 'fine'));
  function row(category, child = false) {
    const wrapper = el('div', undefined, `manage-row${child ? ' child' : ''}${category.archived ? ' archived' : ''}`);
    wrapper.append(el('strong', `${category.name}${category.archived ? ' · archived' : ''}`));
    const actions = el('div', undefined, 'actions');
    actions.append(button('Rename', () => editCategory(category)), button(category.archived ? 'Restore' : 'Archive', () => watchWrite(catRef(category.id).update({ archived: !category.archived }), 'Archive')));
    const siblings = ordered(categories, category.parentId, true); const index = siblings.findIndex(c => c.id === category.id);
    const up = button('↑', () => moveCategory(category, -1)); up.disabled = index === 0; up.setAttribute('aria-label', `Move ${category.name} up`);
    const down = button('↓', () => moveCategory(category, 1)); down.disabled = index === siblings.length - 1; down.setAttribute('aria-label', `Move ${category.name} down`);
    actions.append(up, down);
    if (!child && !category.archived) actions.append(button('＋ Subcategory', () => editCategory(null, category.id)));
    wrapper.append(actions); body.append(wrapper);
  }
  for (const category of ordered(categories, null, true)) { row(category); ordered(categories, category.id, true).forEach(c => row(c, true)); }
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
      snapshots = { categories: null, entries: null }; user = current; $('dialog').close(); $('toast').hidden = true; lastUndo = null;
      clearError(); render();
      if (!user) return;
      const owner = session;
      for (const kind of ['categories', 'entries']) {
        unsubscribers.push(db.collection('users').doc(user.uid).collection(kind).onSnapshot({ includeMetadataChanges: true }, snapshot => {
          if (owner !== session) return;
          snapshots[kind] = snapshot;
          const data = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id, pending: doc.metadata.hasPendingWrites }));
          if (kind === 'categories') categories = data; else entries = data;
          ready = !!snapshots.categories && !!snapshots.entries;
          pending = Object.values(snapshots).reduce((sum, s) => sum + (s?.docs.filter(d => d.metadata.hasPendingWrites).length || 0), 0);
          fromCache = Object.values(snapshots).some(s => !s || s.metadata.fromCache);
          render();
          if ($('dialog').open && $('dialog-title').textContent === 'Your categories') manageCategories();
        }, err => { ready = false; render(); error(new Error(`Cannot access your data (${err.code}). Verify the deployed Firestore rules, then reload.`)); }));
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
$('close-dialog').onclick = () => $('dialog').close();
$('year').onchange = render;
$('retrospective').onclick = pastEntry;
$('manage').onclick = manageCategories;
$('first-category').onclick = () => editCategory();
$('undo').onclick = () => lastUndo && undoEntry(lastUndo);
window.addEventListener('online', updateStatus); window.addEventListener('offline', updateStatus);
boot();
if ('serviceWorker' in navigator) {
  const failed = () => { $('offline-ready').textContent = 'Offline app download failed. Reconnect and reload before going offline.'; };
  $('offline-ready').textContent = 'Saving app for offline use…';
  navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).then(registration => {
    if (registration.active) { $('offline-ready').textContent = 'App saved for offline use.'; return; }
    const worker = registration.installing || registration.waiting;
    if (!worker) { failed(); return; }
    const check = () => {
      if (worker.state === 'activated') $('offline-ready').textContent = 'App saved for offline use.';
      if (worker.state === 'redundant') failed();
    };
    worker.addEventListener('statechange', check); check();
  }).catch(failed);
} else { $('offline-ready').textContent = 'This browser cannot save the app for offline opening.'; }
