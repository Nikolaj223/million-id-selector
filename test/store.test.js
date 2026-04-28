"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { createStore, INITIAL_COUNT, PAGE_SIZE } = require("../server/store");

function ids(page) {
  return page.items.map((item) => item.id);
}

test("left list starts with 1..20 and clamps page size to 20", () => {
  const store = createStore();
  const page = store.listLeft({ offset: 0, limit: 100 });

  assert.equal(page.items.length, PAGE_SIZE);
  assert.equal(page.total, INITIAL_COUNT);
  assert.equal(page.nextOffset, PAGE_SIZE);
  assert.deepEqual(ids(page), Array.from({ length: PAGE_SIZE }, (_, index) => String(index + 1)));
});

test("selection is deduplicated and left list excludes selected ids", () => {
  const store = createStore();
  const result = store.selectIds(["1", "2", "2", "3"]);

  assert.deepEqual(result.selected, ["1", "2", "3"]);
  assert.deepEqual(result.duplicates, ["2"]);
  assert.equal(store.getStateSummary().selectedCount, 3);
  assert.deepEqual(ids(store.listLeft({ offset: 0, limit: 20 })).slice(0, 3), ["4", "5", "6"]);
});

test("selected order can be changed by moving an item before another item", () => {
  const store = createStore();
  store.selectIds(["1", "2", "3"]);

  const move = store.moveSelected({ id: "3", beforeId: "1" });

  assert.equal(move.moved, true);
  assert.deepEqual(ids(store.listSelected({ offset: 0, limit: 20 })), ["3", "1", "2"]);
});

test("custom ids are added once and can be found through search", () => {
  const store = createStore();
  const result = store.addIds(["custom-1", "custom-1", "1", "1000001"]);

  assert.deepEqual(result.added, ["custom-1", "1000001"]);
  assert.deepEqual(result.duplicates, ["custom-1", "1"]);
  assert.equal(store.getStateSummary().customCount, 2);
  assert.deepEqual(ids(store.listLeft({ filter: "custom", offset: 0, limit: 20 })), ["custom-1"]);
});

test("unselect removes ids from selected order and returns them to the left list", () => {
  const store = createStore();
  store.selectIds(["1", "2", "3"]);

  const result = store.unselectIds(["2"]);

  assert.deepEqual(result.removed, ["2"]);
  assert.deepEqual(ids(store.listSelected({ offset: 0, limit: 20 })), ["1", "3"]);
  assert.equal(ids(store.listLeft({ filter: "2", offset: 0, limit: 20 }))[0], "2");
});
