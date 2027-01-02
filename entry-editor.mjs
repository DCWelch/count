import { localInput, parseLocalInput, eventFields, ordered } from './model.mjs';

export function setupEntryEditor({ getEntries, getCategories, isReady, nameOf, updateEntry }) {
  const $ = id => document.getElementById(id);
  const dialog = $('entry-dialog');
  const confirmation = $('entry-delete-confirmation');
  let selectedId = null, baseline = null, originalDate = '', editing = false;
  const current = () => getEntries().find(entry => entry.id === selectedId && !entry.voided);
  const fail = message => { $('entry-error').textContent = message; $('entry-error').hidden = false; };
  function showDetails(entry) {
    const title = document.createElement('span');
    title.textContent = `${nameOf(entry.categoryId)}${entry.subcategoryId ? ` / ${nameOf(entry.subcategoryId)}` : ''} · +${entry.quantity}`;
    const date = document.createElement('small');
    date.textContent = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: entry.timeZone }).format(entry.occurredAt.toDate());
    $('entry-details').replaceChildren(title, date);
  }
  function view() {
    editing = false; baseline = null;
    $('entry-summary').hidden = false;
    $('entry-form').hidden = true; $('entry-edit').hidden = false; $('entry-details').hidden = false;
    $('entry-error').hidden = true;
    refresh();
  }
  function refresh() {
    if (!dialog.open) return;
    const entry = current();
    $('entry-edit').disabled = !isReady() || !entry;
    $('entry-delete-confirm').disabled = !isReady() || !entry;
    $('entry-form').querySelectorAll('input, select, button').forEach(control => { control.disabled = !isReady() || !entry; });
    $('entry-cancel').disabled = false;
    if (!entry) { fail('This entry has been deleted.'); return; }
    if (!editing) showDetails(entry);
    else if ((entry.revision || 0) !== baseline.revision) fail('This entry changed on another device. Cancel and reopen Edit to use the latest version.');
  }
  function options(select, items, value, none = false) {
    select.replaceChildren();
    if (none) select.add(new Option('None', ''));
    for (const item of items) select.add(new Option(`${nameOf(item.id)}${item.archived ? ' (hidden)' : ''}`, item.id));
    select.value = value || '';
  }
  function subcategories(value = '') {
    options($('entry-subcategory'), ordered(getCategories(), $('entry-category').value, true), value, true);
  }
  $('entry-category').onchange = () => subcategories();
  $('entry-edit').onclick = () => {
    const entry = current();
    if (!entry || !isReady()) return;
    baseline = { ...entry, revision: entry.revision || 0 };
    originalDate = localInput(entry.occurredAt.toDate());
    editing = true; $('entry-error').hidden = true;
    options($('entry-category'), ordered(getCategories(), null, true).filter(category => !category.deleted || category.id === entry.categoryId), entry.categoryId);
    subcategories(entry.subcategoryId);
    $('entry-date').value = originalDate;
    $('entry-summary').hidden = true;
    $('entry-details').hidden = true; $('entry-edit').hidden = true; $('entry-form').hidden = false;
    refresh(); $('entry-category').focus();
  };
  $('entry-form').onsubmit = event => {
    event.preventDefault();
    const entry = current();
    if (!entry || !isReady()) { fail('Wait for this entry to load before saving.'); return; }
    if ((entry.revision || 0) !== baseline.revision) { fail('This entry changed on another device. Cancel and reopen Edit before saving.'); return; }
    try {
      const categoryId = $('entry-category').value, subcategoryId = $('entry-subcategory').value || null;
      const quantity = baseline.quantity;
      const categories = getCategories();
      if (!categories.some(c => c.id === categoryId && c.parentId === null)
        || (subcategoryId && !categories.some(c => c.id === subcategoryId && c.parentId === categoryId))) throw new Error('Choose a valid category and subcategory.');
      const changedTime = $('entry-date').value !== originalDate;
      const date = changedTime ? parseLocalInput($('entry-date').value) : baseline.occurredAt.toDate();
      const fields = eventFields(categoryId, subcategoryId, quantity, date);
      // Preserve the original zone, instant (including seconds), and local date unless time was edited.
      const patch = { categoryId, subcategoryId };
      if (changedTime) Object.assign(patch, { occurredAt: date, localDate: fields.localDate, timeZone: fields.timeZone, utcOffsetMinutes: fields.utcOffsetMinutes });
      if (!changedTime && categoryId === baseline.categoryId && subcategoryId === baseline.subcategoryId) { view(); return; }
      updateEntry(selectedId, patch, baseline.revision);
      dialog.close();
    } catch (err) { fail(err.message); }
  };
  $('entry-delete').onclick = () => {
    if (!current() || !isReady()) return;
    confirmation.showModal(); refresh();
  };
  $('entry-delete-cancel').onclick = () => confirmation.close();
  $('entry-delete-close').onclick = () => confirmation.close();
  confirmation.addEventListener('close', () => { if (dialog.open) $('entry-delete').focus(); });
  $('entry-delete-confirm').onclick = () => {
    if (!current() || !isReady()) return;
    confirmation.close();
    updateEntry(selectedId, { voided: true });
    dialog.close();
  };
  $('entry-cancel').onclick = () => { view(); $('entry-edit').focus(); };
  $('entry-close').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    if (confirmation.open) confirmation.close();
    if (!document.querySelector('dialog[open]')) document.body.classList.remove('editing-categories');
    const target = [...document.querySelectorAll('.history-entry')].find(node => node.dataset.entryId === selectedId);
    (target || document.getElementById('history-close')).focus();
    selectedId = null; baseline = null; editing = false;
  });
  for (const modal of [dialog, confirmation]) {
    let backdropPress = false;
    const outside = event => { const r = modal.getBoundingClientRect(); return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom; };
    modal.addEventListener('pointerdown', event => { backdropPress = event.target === modal && outside(event); });
    modal.addEventListener('click', event => {
      if (backdropPress && event.target === modal && outside(event)) modal.close();
      backdropPress = false;
    });
  }
  return {
    open(id) {
      selectedId = id;
      if (!current()) return;
      view(); dialog.showModal(); refresh();
      document.body.classList.add('editing-categories');
    },
    refresh,
    reset() { if (confirmation.open) confirmation.close(); if (dialog.open) dialog.close(); },
    isOpen: () => dialog.open
  };
}
