export function localDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function localInput(date = new Date()) {
  return `${localDate(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
export function parseLocalInput(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || localInput(date) !== value) throw new Error('Choose a valid local date and time. This time may fall in a daylight-saving gap.');
  return date;
}
export function inPeriod(entry, year) { return year === 'all' || entry.localDate.slice(0, 4) === year; }
export function totals(entries, year = 'all') {
  const result = new Map();
  for (const entry of entries) {
    if (entry.voided || !inPeriod(entry, year)) continue;
    for (const id of [entry.categoryId, entry.subcategoryId].filter(Boolean)) result.set(id, (result.get(id) || 0) + entry.quantity);
  }
  return result;
}
export function ordered(categories, parentId = null, archived = false) {
  return categories.filter(c => c.parentId === parentId && (archived || !c.archived)).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}
export function eventFields(categoryId, subcategoryId, quantity, date) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) throw new Error('Quantity must be a whole number between 1 and 9,999.');
  if (!Number.isFinite(date.getTime()) || date.getTime() > Date.now() + 60000) throw new Error('Choose a date and time in the past.');
  return { categoryId, subcategoryId, quantity, localDate: localDate(date), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, utcOffsetMinutes: -date.getTimezoneOffset(), voided: false };
}
export const FIXED_CATEGORIES = Object.freeze([
  { id: 'count-ice-cream', name: 'Ice Cream' },
  { id: 'count-coffee', name: 'Coffee' },
  { id: 'count-soda', name: 'Soda' },
  { id: 'count-tea', name: 'Tea' },
  { id: 'count-hot-cocoa', name: 'Hot Cocoa' }
]);
// Include matching legacy roots without rewriting events or counting children twice.
export function fixedCategoryTotal(category, categories, sums) {
  const ids = new Set([category.id, ...categories.filter(c => c.parentId === null && c.name.trim().toLowerCase() === category.name.toLowerCase()).map(c => c.id)]);
  return [...ids].reduce((sum, id) => sum + (sums.get(id) || 0), 0);
}

// Matching legacy roots already contribute to the built-in cards; don't show them twice.
export function mainCategories(categories) {
  const names = new Set(FIXED_CATEGORIES.map(category => category.name.toLowerCase()));
  const ids = new Set(FIXED_CATEGORIES.map(category => category.id));
  return [...FIXED_CATEGORIES, ...ordered(categories, null, true).filter(category => !category.deleted && !ids.has(category.id) && !names.has(category.name.trim().toLowerCase()))];
}
