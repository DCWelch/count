import { initializeApp } from './vendor/firebase-app.js';
import { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from './vendor/firebase-auth.js';
import { initializeFirestore, CACHE_SIZE_UNLIMITED, enableMultiTabIndexedDbPersistence, collection, doc, onSnapshot, updateDoc, setDoc, runTransaction, waitForPendingWrites, Timestamp, serverTimestamp } from './vendor/firebase-firestore.js';
import { totals, ordered, eventFields, FIXED_CATEGORIES, fixedCategoryTotal, mainCategories } from './model.mjs';
import { countFeedback } from './feedback.mjs';
import { setupEntryEditor } from './entry-editor.mjs';
import { startAppUpdates } from './updates.mjs';

window.countBooted = true;
const $ = id => document.getElementById(id);
const el = (tag, text, className) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node; };
const button = (text, action, className) => { const b = el('button', text, className); b.type = 'button'; b.onclick = action; return b; };
let db, auth, user, categories = [], entries = [], unsubscribers = [], ready = false, pending = 0, fromCache = true, lastUndo = null, toastTimer;
let snapshots = { categories: null, entries: null };
let session = 0, preparing = false, unsettledWrites = 0, countsPresented = false;
function error(err) {
  window.finishCountStartup?.();
  $('error').textContent = err.message || String(err); $('error').hidden = false;
  if ($('history-dialog').open) { $('history-error').textContent = $('error').textContent; $('history-error').hidden = false; }
  if ($('entry-dialog').open) { $('entry-error').textContent = $('error').textContent; $('entry-error').hidden = false; }
  if ($('category-editor').open) { $('category-editor-error').textContent = $('error').textContent; $('category-editor-error').hidden = false; }
}
function clearError() { $('error').hidden = true; $('category-editor-error').hidden = true; $('history-error').hidden = true; }
function watchWrite(promise, label = 'Change', onFailure) {
  const owner = session;
  unsettledWrites++;
  promise.catch(err => { if (owner !== session) return; onFailure?.(); error(new Error(`${label} could not sync (${err.code || err.message}). Check your connection and Firebase rules before retrying.`)); }).finally(() => { unsettledWrites--; });
}
const catRef = id => doc(db, 'users', user.uid, 'categories', id);
const entryRef = id => doc(db, 'users', user.uid, 'entries', id);
const nameOf = id => FIXED_CATEGORIES.find(c => c.id === id)?.name || categories.find(c => c.id === id)?.name || 'Archived category';
function updateStatus() {
  const message = !user ? '' : pending ? `${pending} change${pending === 1 ? '' : 's'} waiting to sync` : !navigator.onLine ? 'Offline' : '';
  $('status').textContent = message;
  $('status').hidden = !message;
  document.documentElement.dataset.synced = String(!!user && ready && !fromCache && !pending && navigator.onLine);
}
function setNavigationMenu(open, restoreFocus = false) {
  $('navigation-control').classList.toggle('is-open', open);
  $('navigation-panel').inert = !open;
  $('navigation-panel').setAttribute('aria-hidden', String(!open));
  $('navigation-toggle').setAttribute('aria-expanded', String(open));
  if (open) requestAnimationFrame(() => requestAnimationFrame(() => {
    if ($('navigation-toggle').getAttribute('aria-expanded') === 'true' && $('navigation-control').contains(document.activeElement)) $('show-counts').focus({ preventScroll: true });
  }));
  else {
    $('navigation-status').hidden = true;
    if (restoreFocus) $('navigation-toggle').focus();
  }
}
function render() {
  updateStatus();
  $('welcome').hidden = !!user;
  // Don't paint defaults while Auth, categories, and entries restore independently.
  // For the first frame, use a complete cache pair or a complete server pair.
  const initialPair = snapshots.categories && snapshots.entries
    && (!navigator.onLine || snapshots.categories.metadata.fromCache === snapshots.entries.metadata.fromCache);
  if (!user || !ready || (!countsPresented && !initialPair)) {
    $('counter').hidden = true;
    if (!user) window.finishCountStartup?.();
    return;
  }
  $('account').textContent = user.email || 'Signed in';
  const sums = totals(entries);
  const roots = mainCategories(categories);
  for (const card of [...$('cards').children]) if (!roots.some(category => card.id === `card-${category.id}`)) card.remove();
  for (const [index, category] of roots.entries()) {
    const card = $(`card-${category.id}`) || createCard(category);
    if ($('cards').children[index] !== card) $('cards').insertBefore(card, $('cards').children[index] || null);
    card.querySelector('.category-name').textContent = category.name;
    card.querySelector('.subcategory-form input').setAttribute('aria-label', `New ${category.name} subcategory`);
    card.querySelector('.category-toggle').setAttribute('aria-label', `${category.name} subcategories`);
    card.querySelector('.card-main > .count-button').setAttribute('aria-label', `Count ${category.name}`);
    card.hidden = !!categories.find(item => item.id === category.id)?.archived;
    card.querySelector('.total').textContent = String(FIXED_CATEGORIES.some(item => item.id === category.id) ? fixedCategoryTotal(category, categories, sums) : (sums.get(category.id) || 0));
    const children = ordered(categories, category.id);
    const list = card.querySelector('.subcategory-list');
    for (const row of list.children) if (!children.some(child => child.id === row.dataset.id)) row.remove();
    for (const child of children) {
      let row = $(`subcategory-${child.id}`);
      if (!row) {
        row = el('div', undefined, 'subcategory-row'); row.id = `subcategory-${child.id}`; row.dataset.id = child.id;
        const labelGroup = el('div', undefined, 'subcategory-label-group');
        const remove = button('', () => { closeEdit(); archiveSubcategory(child.id); }, 'subcategory-delete'); remove.hidden = true;
        const cross = el('span', undefined, 'delete-icon'); cross.setAttribute('aria-hidden', 'true'); remove.append(cross);
        remove.setAttribute('aria-label', `Delete ${child.name}`);
        const label = button(child.name, () => {}, 'subcategory-name');
        label.setAttribute('aria-label', `Edit ${child.name}`);
        const edit = el('form', undefined, 'subcategory-edit'); edit.hidden = true;
        const input = el('input'); input.maxLength = 60; input.setAttribute('aria-label', `Rename ${child.name}`);
        let originalName = '';
        function closeEdit(restoreFocus = false) {
          edit.hidden = true; remove.hidden = true; label.hidden = false; input.setCustomValidity('');
          if (restoreFocus) label.focus();
        }
        function finishEdit(restoreFocus = false) {
          if (edit.hidden) return;
          const name = input.value.trim();
          const current = categories.find(item => item.id === child.id);
          // An unchanged draft must not overwrite a rename received from another device.
          if (!name || name === originalName || !current || current.archived) { closeEdit(restoreFocus); return; }
          if (!ready) { error(new Error('Name was not saved. Wait for your data to load and try again.')); closeEdit(restoreFocus); return; }
          if (current.name !== originalName) { error(new Error('This subcategory changed on another device. Please edit its updated name.')); closeEdit(restoreFocus); return; }
          if (ordered(categories, category.id).some(sibling => sibling.id !== child.id && sibling.name.trim().toLowerCase() === name.toLowerCase())) {
            error(new Error('Name was not saved: that subcategory already exists.')); closeEdit(restoreFocus); return;
          }
          clearError();
          watchWrite(updateDoc(catRef(child.id), { name }), 'Rename subcategory');
          closeEdit(restoreFocus);
        }
        input.oninput = () => input.setCustomValidity('');
        edit.append(input);
        const beginEdit = () => {
          if (!ready || !edit.hidden) return;
          clearError();
          label.hidden = true; remove.hidden = false; edit.hidden = false;
          originalName = categories.find(item => item.id === child.id)?.name || child.name;
          input.value = originalName;
          input.focus(); input.select();
        };
        row.onclick = event => {
          if (!event.target.closest('.count-button, .subcategory-delete, .subcategory-edit')) beginEdit();
        };
        // Clicking blank space in the same row must not blur and reopen a draft.
        row.onpointerdown = event => {
          if (!edit.hidden && !event.target.closest('button, input, .subcategory-edit')) event.preventDefault();
        };
        label.onkeydown = event => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); beginEdit(); }
        };
        input.onkeydown = event => {
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeEdit(true); }
        };
        // Deleting should not first save a half-edited name. Keep the field's
        // focus on pointer-down so the click can archive before blur hides X.
        remove.onpointerdown = event => event.preventDefault();
        input.onblur = event => { if (event.relatedTarget !== remove) finishEdit(); };
        remove.onblur = event => { if (event.relatedTarget !== input) finishEdit(); };
        edit.onsubmit = event => { event.preventDefault(); finishEdit(true); };
        labelGroup.append(remove, label, edit);
        const controls = el('div', undefined, 'card-count');
        controls.append(el('span', '0', 'subcategory-total'), countButton(child.name, category.id, child.id));
        row.append(labelGroup, controls); list.append(row);
      }
      const count = sums.get(child.id) || 0;
      const label = row.querySelector('.subcategory-name');
      const remove = row.querySelector('.subcategory-delete');
      label.textContent = child.name;
      label.setAttribute('aria-label', `Edit ${child.name}`);
      remove.setAttribute('aria-label', `Delete ${child.name}`);
      remove.disabled = !ready || count > 0;
      remove.title = count > 0 ? 'Delete is available when the count is 0.' : `Delete ${child.name}`;
      row.querySelector('.subcategory-edit input').setAttribute('aria-label', `Rename ${child.name}`);
      row.querySelector('.subcategory-total').textContent = String(count);
      const countControl = row.querySelector('.count-button');
      countControl.disabled = !ready;
      countControl.setAttribute('aria-label', `Count ${child.name}`);
    }
    card.querySelectorAll('.count-button, .add-subcategory, .subcategory-form button').forEach(control => { control.disabled = !ready; });
  }
  $('empty-categories').hidden = !ready || roots.some(category => !categories.find(item => item.id === category.id)?.archived);
  renderCategoryOptions();
  entryEditor.refresh();
  $('entries').replaceChildren();
  const recent = entries.filter(e => !e.voided).sort((a, b) => b.occurredAt.toMillis() - a.occurredAt.toMillis() || b.id.localeCompare(a.id)).slice(0, 30);
  for (const entry of recent) {
    const row = el('li');
    const open = button('', () => entryEditor.open(entry.id), 'history-entry');
    open.dataset.entryId = entry.id;
    const label = el('span', `${nameOf(entry.categoryId)}${entry.subcategoryId ? ` / ${nameOf(entry.subcategoryId)}` : ''} · +${entry.quantity}`);
    label.append(el('small', new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: entry.timeZone }).format(entry.occurredAt.toDate())));
    open.append(label); row.append(open); $('entries').append(row);
  }
  if (!recent.length) $('entries').append(el('li', ready ? 'No entries yet.' : 'Loading saved entries…'));
  countsPresented = true;
  $('counter').hidden = false;
  window.finishCountStartup?.();
}
const entryEditor = setupEntryEditor({
  getEntries: () => entries, getCategories: () => categories, isReady: () => ready, nameOf,
  updateEntry(id, patch, revision) {
    clearError();
    if (patch.occurredAt) patch.occurredAt = Timestamp.fromDate(patch.occurredAt);
    if (revision !== undefined) Object.assign(patch, { revision: revision + 1, updatedAt: serverTimestamp() });
    watchWrite(updateDoc(entryRef(id), patch), patch.voided ? 'Delete entry' : 'Edit entry');
    if (lastUndo === id) { lastUndo = null; $('toast').hidden = true; }
  }
});
// Root visibility uses the existing archive field. Entries and children are untouched.
function renderCategoryOptions() {
  const roots = mainCategories(categories);
  for (const row of [...$('category-options').children]) if (!roots.some(category => row.id === `option-${category.id}`)) row.remove();
  $('add-category').disabled = !ready;
  $('category-form').querySelector('button[type=submit]').disabled = !ready;
  for (const [index, category] of roots.entries()) {
    let row = $(`option-${category.id}`);
    if (!row) {
      row = el('div', undefined, 'category-option'); row.id = `option-${category.id}`;
      const custom = !FIXED_CATEGORIES.some(item => item.id === category.id);
      const title = custom ? button(category.name, () => {}, 'category-option-name custom-category-name') : el('span', category.name, 'category-option-name');
      if (custom) {
        row.classList.add('custom-category-option');
        const form = el('form', undefined, 'category-rename'); form.hidden = true;
        const remove = button('', () => {
          const current = categories.find(item => item.id === category.id);
          if (!ready || !current || current.deleted || (totals(entries).get(category.id) || 0) !== 0) return;
          clearError(); closeEdit();
          watchWrite(updateDoc(catRef(category.id), { deleted: true, archived: true }), 'Delete category');
        }, 'custom-category-delete');
        const icon = el('span', undefined, 'delete-icon'); icon.setAttribute('aria-hidden', 'true'); remove.append(icon);
        const input = el('input'); input.maxLength = 60;
        let originalName = '';
        function closeEdit(restoreFocus = false) {
          form.hidden = true; title.hidden = false;
          if (restoreFocus) title.focus();
        }
        function finishEdit(restoreFocus = false) {
          if (form.hidden) return;
          const name = input.value.trim();
          const current = categories.find(item => item.id === category.id);
          if (!name || name === originalName || !current || current.deleted) { closeEdit(restoreFocus); return; }
          if (!ready || current.name !== originalName) {
            error(new Error('This category changed or is still loading. Reopen it before renaming.')); closeEdit(restoreFocus); return;
          }
          if ([...FIXED_CATEGORIES, ...categories.filter(item => item.parentId === null && !item.deleted && item.id !== category.id)].some(item => item.name.trim().toLowerCase() === name.toLowerCase())) {
            error(new Error('Name was not saved: that category already exists.')); closeEdit(restoreFocus); return;
          }
          clearError(); watchWrite(updateDoc(catRef(category.id), { name }), 'Rename category'); closeEdit(restoreFocus);
        }
        row.onclick = event => {
          if (event.target.closest('.count-button, .category-rename') || !ready || !form.hidden) return;
          clearError(); originalName = categories.find(item => item.id === category.id)?.name || category.name;
          input.value = originalName; form.hidden = false; title.hidden = true; input.focus(); input.select();
        };
        row.onpointerdown = event => { if (!form.hidden && !event.target.closest('button, input')) event.preventDefault(); };
        input.onkeydown = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeEdit(true); } };
        remove.onpointerdown = event => event.preventDefault();
        input.onblur = event => { if (event.relatedTarget !== remove) finishEdit(); };
        remove.onblur = event => { if (event.relatedTarget !== input) finishEdit(); };
        form.onsubmit = event => { event.preventDefault(); finishEdit(true); };
        row.finishRename = finishEdit;
        form.append(remove, input); row.append(form);
      }
      const toggle = button('', () => {
        const current = categories.find(item => item.id === category.id);
        if (!ready || !current) return;
        clearError();
        watchWrite(updateDoc(catRef(category.id), { archived: !current.archived }), 'Category visibility');
      }, 'count-button');
      const icon = el('span', undefined, 'plus-icon'); icon.setAttribute('aria-hidden', 'true'); toggle.append(icon);
      row.append(title, toggle); $('category-options').append(row);
    }
    if ($('category-options').children[index] !== row) $('category-options').insertBefore(row, $('category-options').children[index] || null);
    const removed = !!categories.find(item => item.id === category.id)?.archived;
    row.classList.toggle('is-removed', removed);
    const title = row.querySelector('.category-option-name'); title.textContent = category.name;
    const remove = row.querySelector('.custom-category-delete');
    if (remove) {
      title.setAttribute('aria-label', `Edit ${category.name} category`);
      row.querySelector('input').setAttribute('aria-label', `Rename ${category.name} category`);
      remove.setAttribute('aria-label', `Delete ${category.name} category`);
      remove.disabled = !ready || (totals(entries).get(category.id) || 0) !== 0;
      remove.title = remove.disabled ? 'Delete is available when the category count is 0.' : `Delete ${category.name}`;
    }
    const toggle = row.querySelector('.count-button');
    toggle.disabled = !ready;
    toggle.setAttribute('aria-label', `${removed ? 'Add' : 'Remove'} ${category.name}`);
  }
}
function openCategoryEditor() {
  if (!user || $('category-editor').open) return;
  setNavigationMenu(false);
  $('category-editor-error').hidden = true;
  renderCategoryOptions();
  $('category-editor').showModal();
  document.body.classList.add('editing-categories');
}
$('edit-categories').onclick = openCategoryEditor;
$('empty-categories').onclick = openCategoryEditor;
$('close-category-editor').onclick = () => $('category-editor').close();
$('category-editor').addEventListener('close', () => {
  for (const row of $('category-options').children) row.finishRename?.();
  resetCategoryForm();
  if (!document.querySelector('dialog[open]')) document.body.classList.remove('editing-categories');
  if (user) $('navigation-toggle').focus();
});
let backdropPress = false;
const outsideEditor = event => {
  const bounds = $('category-editor').getBoundingClientRect();
  return event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom;
};
$('category-editor').addEventListener('pointerdown', event => { backdropPress = event.target === $('category-editor') && outsideEditor(event); });
$('category-editor').addEventListener('click', event => {
  if (backdropPress && event.target === $('category-editor') && outsideEditor(event)) $('category-editor').close();
  backdropPress = false;
});
function resetCategoryForm() {
  $('category-form').hidden = true; $('add-category').hidden = false;
  $('category-name').value = ''; $('category-name').setCustomValidity('');
}
$('add-category').onclick = () => {
  if (!ready) return;
  $('category-form').hidden = false; $('add-category').hidden = true;
  $('category-name').focus();
};
$('cancel-category').onclick = () => { resetCategoryForm(); $('add-category').focus(); };
$('category-name').oninput = () => $('category-name').setCustomValidity('');
$('category-form').onsubmit = event => {
  event.preventDefault();
  if (!ready) return;
  const input = $('category-name'), name = input.value.trim();
  if (!name) { input.setCustomValidity('Enter a name.'); input.reportValidity(); return; }
  if ([...FIXED_CATEGORIES, ...categories.filter(category => category.parentId === null && !category.deleted)].some(category => category.name.trim().toLowerCase() === name.toLowerCase())) {
    input.setCustomValidity('That category already exists. You can restore hidden categories above.'); input.reportValidity(); return;
  }
  clearError();
  const ref = catRef(crypto.randomUUID());
  const order = Math.max(FIXED_CATEGORIES.length - 1, ...categories.filter(category => category.parentId === null).map(category => category.order)) + 1;
  watchWrite(setDoc(ref, { name, parentId: null, archived: false, order, createdAt: serverTimestamp() }), 'Add category');
  resetCategoryForm(); $('add-category').focus();
};
$('show-history').onclick = () => {
  if (!user || $('history-dialog').open) return;
  setNavigationMenu(false); $('history-error').hidden = true;
  $('history-dialog').showModal(); document.body.classList.add('editing-categories');
};
$('history-close').onclick = () => $('history-dialog').close();
$('history-dialog').addEventListener('close', () => {
  if (!document.querySelector('dialog[open]')) document.body.classList.remove('editing-categories');
  if (user) $('navigation-toggle').focus();
});
let historyBackdropPress = false;
const outsideHistory = event => {
  const r = $('history-dialog').getBoundingClientRect();
  return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom;
};
$('history-dialog').addEventListener('pointerdown', event => { historyBackdropPress = event.target === $('history-dialog') && outsideHistory(event); });
$('history-dialog').addEventListener('click', event => {
  if (historyBackdropPress && event.target === $('history-dialog') && outsideHistory(event)) $('history-dialog').close();
  historyBackdropPress = false;
});
function archiveSubcategory(id) {
  if (!ready) return;
  const child = categories.find(item => item.id === id && !item.archived);
  if (!child) return;
  if ((totals(entries).get(id) || 0) > 0) {
    error(new Error('A subcategory can only be deleted when its count is 0.'));
    return;
  }
  watchWrite(updateDoc(catRef(id), { archived: true }), 'Delete subcategory');
}
function countButton(name, categoryId, subcategoryId = null) {
  const add = button('', event => {
    if (!ready) return;
    record(categoryId, subcategoryId);
    countFeedback(event.currentTarget);
  }, 'count-button');
  // A geometric plus stays centered independently of font metrics.
  const plus = el('span', undefined, 'plus-icon'); plus.setAttribute('aria-hidden', 'true'); add.append(plus);
  add.setAttribute('aria-label', `Count ${name}`);
  return add;
}
function createCard(category) {
  const card = el('article', undefined, 'card'); card.id = `card-${category.id}`;
  const main = el('div', undefined, 'card-main');
  const panel = el('div', undefined, 'subcategories'); panel.id = `children-${category.id}`; panel.hidden = true;
  const toggle = button('', () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
  }, 'category-toggle');
  toggle.setAttribute('aria-label', `${category.name} subcategories`);
  toggle.setAttribute('aria-expanded', 'false'); toggle.setAttribute('aria-controls', panel.id);
  const title = el('span', category.name, 'category-name');
  toggle.append(title, el('span', '0', 'total'));
  main.append(toggle, countButton(category.name, category.id));
  card.onclick = event => {
    if (!event.target.closest('button, .subcategories')) toggle.click();
  };
  const form = el('form', undefined, 'subcategory-form'); form.hidden = true;
  const input = el('input'); input.required = true; input.maxLength = 60; input.placeholder = 'Subcategory name';
  input.setAttribute('aria-label', `New ${category.name} subcategory`);
  const save = el('button', 'Add'); save.type = 'submit';
  const add = button('Add subcategory', () => { add.hidden = true; form.hidden = false; input.focus(); }, 'add-subcategory');
  const cancel = button('Cancel', () => { form.hidden = true; add.hidden = false; input.value = ''; input.setCustomValidity(''); add.focus(); });
  input.oninput = () => input.setCustomValidity('');
  form.append(input, save, cancel);
  form.onsubmit = event => {
    event.preventDefault();
    if (!ready) return;
    const name = input.value.trim();
    if (!name) { input.setCustomValidity('Enter a name.'); input.reportValidity(); return; }
    if (ordered(categories, category.id).some(child => child.name.toLowerCase() === name.toLowerCase())) {
      input.setCustomValidity('That subcategory already exists.'); input.reportValidity(); return;
    }
    const siblings = ordered(categories, category.id, true);
    const ref = catRef(crypto.randomUUID());
    watchWrite(setDoc(ref, { name, parentId: category.id, order: Math.max(-1, ...siblings.map(child => child.order)) + 1, archived: false, createdAt: serverTimestamp() }), 'Subcategory');
    input.value = ''; form.hidden = true; add.hidden = false; add.focus();
  };
  panel.append(el('div', undefined, 'subcategory-list'), add, form);
  card.append(main, panel); $('cards').append(card);
  return card;
}
async function prepareCategories() {
  if (preparing || !user || snapshots.categories?.metadata.fromCache || FIXED_CATEGORIES.every(c => categories.some(saved => saved.id === c.id))) return;
  preparing = true;
  const owner = session;
  const refs = FIXED_CATEGORIES.map(c => catRef(c.id));
  try {
    // One-time online setup. Transactions avoid duplicate creation or timestamp
    // conflicts when two devices initialize the same account concurrently.
    await runTransaction(db, async transaction => {
      const docs = await Promise.all(refs.map(ref => transaction.get(ref)));
      docs.forEach((doc, index) => {
        if (!doc.exists()) transaction.set(refs[index], { name: FIXED_CATEGORIES[index].name, parentId: null, order: index, archived: false, createdAt: serverTimestamp() });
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
  watchWrite(setDoc(ref, { ...data, occurredAt: Timestamp.fromDate(date), createdAt: serverTimestamp() }), 'Count', () => { if (lastUndo === ref.id) $('toast').hidden = true; });
  lastUndo = ref.id;
  $('toast').querySelector('span').textContent = `${nameOf(subcategoryId || categoryId)} +${quantity}`;
  $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 8000);
}
function undoEntry(id) {
  if (!ready) return;
  // Idempotent tombstone: concurrent undo actions cannot subtract twice.
  watchWrite(updateDoc(entryRef(id), { voided: true }), 'Undo');
  if (lastUndo === id) $('toast').hidden = true;
}
async function boot() {
  try {
    const firebaseApp = initializeApp(window.firebaseConfig);
    // Restore the saved session without loading Google's online sign-in iframe.
    auth = initializeAuth(firebaseApp, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
    db = initializeFirestore(firebaseApp, { cacheSizeBytes: CACHE_SIZE_UNLIMITED });
    // Explicitly fail closed if durable cache is unavailable, rather than silently counting in RAM.
    await enableMultiTabIndexedDbPersistence(db);
    onAuthStateChanged(auth, current => {
      if (current) window.beginCountStartup?.();
      countsPresented = false;
      session++; unsubscribers.forEach(fn => fn()); unsubscribers = []; categories = []; entries = []; pending = 0; fromCache = true; ready = false;
      snapshots = { categories: null, entries: null }; user = current; preparing = false; setNavigationMenu(false); $('toast').hidden = true; lastUndo = null;
      entryEditor.reset();
      if ($('history-dialog').open) $('history-dialog').close();
      resetCategoryForm();
      if ($('category-editor').open) $('category-editor').close();
      $('category-options').replaceChildren();
      $('cards').replaceChildren(); document.querySelectorAll('.count-feedback').forEach(node => node.remove());
      clearError(); render();
      if (!user) return;
      const owner = session;
      for (const kind of ['categories', 'entries']) {
        unsubscribers.push(onSnapshot(collection(db, 'users', user.uid, kind), { includeMetadataChanges: true }, snapshot => {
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
      try { await signInWithPopup(auth, new GoogleAuthProvider(), browserPopupRedirectResolver); await navigator.storage?.persist?.(); }
      catch (err) { error(new Error(`Google sign-in failed (${err.code || err.message}). Allow pop-ups and try in Safari or Chrome while online.`)); }
      finally { $('sign-in').disabled = false; }
    };
    $('sign-out').onclick = async () => {
      if (!navigator.onLine || fromCache || pending) { error(new Error('Wait until all changes are synced before signing out.')); return; }
      try { await waitForPendingWrites(db); await signOut(auth); } catch (err) { error(err); }
    };
  } catch (err) {
    $('status').textContent = 'Storage unavailable';
    error(new Error(`Count needs persistent browser storage to save offline safely (${err.code || err.message}). Enable site storage, leave private browsing, and reload.`));
  }
}
$('navigation-toggle').onclick = () => setNavigationMenu($('navigation-toggle').getAttribute('aria-expanded') !== 'true');
$('show-counts').onclick = () => { setNavigationMenu(false, true); window.scrollTo({ top: 0 }); };
$('show-stats').onclick = () => {
  $('navigation-status').textContent = 'Stats coming soon.';
  $('navigation-status').hidden = false;
};
document.addEventListener('click', event => {
  if (!$('navigation-control').contains(event.target)) setNavigationMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && $('navigation-toggle').getAttribute('aria-expanded') === 'true') setNavigationMenu(false, true);
});
document.addEventListener('focusin', event => {
  if (!$('navigation-control').contains(event.target)) setNavigationMenu(false);
});
$('undo').onclick = () => lastUndo && undoEntry(lastUndo);
const connectivityChanged = () => { if (user && !countsPresented) render(); else updateStatus(); };
window.addEventListener('online', connectivityChanged); window.addEventListener('offline', connectivityChanged);
boot();
startAppUpdates({
  canReload: () => !unsettledWrites && !preparing && (!user || (ready && !pending && !fromCache))
    && !$('history-dialog').open && !entryEditor.isOpen() && !$('category-editor').open && !$('sign-in').disabled && $('error').hidden && $('toast').hidden
    && ![...document.querySelectorAll('.subcategory-edit, .subcategory-form')].some(form => !form.hidden)
});
