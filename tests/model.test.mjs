import test from 'node:test';
import assert from 'node:assert/strict';
import { totals, ordered, localDate, localInput, parseLocalInput, eventFields, FIXED_CATEGORIES, fixedCategoryTotal, mainCategories } from '../model.mjs';

test('fixed cards include matching legacy roots without double-counting children', () => {
  const coffee = FIXED_CATEGORIES.find(c => c.name === 'Coffee');
  const categories = [
    { id: coffee.id, name: 'Coffee', parentId: null },
    { id: 'legacy', name: ' coffee ', parentId: null, archived: true },
    { id: 'child', name: 'Coffee', parentId: 'legacy' },
    { id: 'unrelated', name: 'Books', parentId: null }
  ];
  const sums = new Map([[coffee.id, 2], ['legacy', 3], ['child', 3], ['unrelated', 8]]);
  assert.equal(fixedCategoryTotal(coffee, categories, sums), 5);
  assert.equal(fixedCategoryTotal(FIXED_CATEGORIES[0], categories, sums), 0);
});

test('parent includes direct and child events, undo excludes an event, years use recorded local date', () => {
  const entries = [
    { categoryId: 'coffee', subcategoryId: null, quantity: 1, localDate: '2025-12-31', voided: false },
    { categoryId: 'coffee', subcategoryId: 'matcha', quantity: 3, localDate: '2026-01-01', voided: false },
    { categoryId: 'coffee', subcategoryId: 'matcha', quantity: 2, localDate: '2026-01-01', voided: true }
  ];
  assert.equal(totals(entries).get('coffee'), 4);
  assert.equal(totals(entries).get('matcha'), 3);
  assert.equal(totals(entries, '2025').get('coffee'), 1);
  assert.equal(totals(entries, '2026').get('coffee'), 3);
  assert.equal(totals(entries, '2027').size, 0);
});
test('ordering is deterministic with concurrent equal ranks; archives are opt-in', () => {
  const categories = [{ id: 'b', parentId: null, order: 0, archived: false }, { id: 'a', parentId: null, order: 0, archived: false }, { id: 'c', parentId: null, order: 1, archived: true }, { id: 'd', parentId: 'a', order: 0, archived: false }];
  assert.deepEqual(ordered(categories).map(c => c.id), ['a', 'b']);
  assert.deepEqual(ordered(categories, null, true).map(c => c.id), ['a', 'b', 'c']);
  assert.deepEqual(ordered(categories, 'a').map(c => c.id), ['d']);
});
test('past entries preserve local calendar date, zone, and offset', () => {
  const date = new Date(2025, 11, 31, 23, 30);
  const data = eventFields('coffee', 'matcha', 4, date);
  assert.equal(data.localDate, '2025-12-31');
  assert.equal(data.utcOffsetMinutes, -date.getTimezoneOffset());
  assert.ok(data.timeZone);
  assert.equal(localDate(date), '2025-12-31');
  assert.equal(parseLocalInput(localInput(date)).getTime(), date.getTime());
});
test('invalid quantities, times and future entries are rejected', () => {
  for (const n of [0, -1, 1.5, 10000, NaN]) assert.throws(() => eventFields('a', null, n, new Date()));
  assert.throws(() => eventFields('a', null, 1, new Date(Date.now() + 3600000)));
  assert.throws(() => parseLocalInput('2025-02-30T12:00'));
  assert.throws(() => parseLocalInput('invalid'));
});


test('main categories include custom roots once and retain built-in legacy totals', () => {
  const categories = [
    { id: 'legacy-coffee', name: ' Coffee ', parentId: null, archived: false, order: 0 },
    { id: 'books', name: 'Books', parentId: null, archived: false, order: 5 },
    { id: 'walks', name: 'Walks', parentId: null, archived: true, order: 6 },
    { id: 'fiction', name: 'Fiction', parentId: 'books', archived: false, order: 0 },
    { id: 'deleted', name: 'Old category', parentId: null, archived: true, deleted: true, order: 7 }
  ];
  assert.deepEqual(mainCategories(categories).map(c => c.id), [...FIXED_CATEGORIES.map(c => c.id), 'books', 'walks']);
});
