"use strict";

const INITIAL_COUNT = 1000000;
const PAGE_SIZE = 20;
const MAX_ID_LENGTH = 128;
const MAX_BATCH_READS = 80;
const MAX_BATCH_MUTATIONS = 200;
const MAX_ADDITION_BATCH = 1000;
const MAX_SEARCH_CACHE_ENTRIES = 32;

function normalizeId(value) {
  const id = String(value ?? "").trim();
  if (!id || id.length > MAX_ID_LENGTH) {
    return null;
  }
  return id;
}

function sanitizeFilter(value) {
  return String(value ?? "").trim().slice(0, MAX_ID_LENGTH);
}

function isInitialId(id) {
  if (!/^[1-9]\d*$/.test(id)) {
    return false;
  }

  const numericId = Number(id);
  return (
    Number.isSafeInteger(numericId) &&
    numericId >= 1 &&
    numericId <= INITIAL_COUNT &&
    String(numericId) === id
  );
}

function clampOffset(value) {
  const offset = Number(value);
  if (!Number.isFinite(offset) || offset < 0) {
    return 0;
  }
  return Math.floor(offset);
}

function clampLimit(value) {
  const limit = Number(value);
  if (!Number.isFinite(limit) || limit <= 0) {
    return PAGE_SIZE;
  }
  return Math.min(PAGE_SIZE, Math.floor(limit));
}

function matchesFilter(id, filter) {
  return !filter || id.includes(filter);
}

function pageResponse(items, total, offset) {
  const nextOffset = offset + items.length;
  return {
    items: items.map((id) => ({ id })),
    total,
    nextOffset,
    hasMore: nextOffset < total
  };
}

function createInitialSearchIndex() {
  const cache = new Map();

  function get(filter) {
    if (cache.has(filter)) {
      const value = cache.get(filter);
      cache.delete(filter);
      cache.set(filter, value);
      return value;
    }

    const matches = [];
    for (let numericId = 1; numericId <= INITIAL_COUNT; numericId += 1) {
      if (String(numericId).includes(filter)) {
        matches.push(numericId);
      }
    }

    const typedMatches = Uint32Array.from(matches);
    cache.set(filter, typedMatches);

    while (cache.size > MAX_SEARCH_CACHE_ENTRIES) {
      const oldestKey = cache.keys().next().value;
      cache.delete(oldestKey);
    }

    return typedMatches;
  }

  return { get };
}

function createStore() {
  const customIds = new Set();
  const customOrder = [];
  const selectedSet = new Set();
  const searchIndex = createInitialSearchIndex();
  let selectedOrder = [];

  function itemExists(id) {
    return isInitialId(id) || customIds.has(id);
  }

  function getStateSummary() {
    return {
      initialCount: INITIAL_COUNT,
      customCount: customOrder.length,
      totalCount: INITIAL_COUNT + customOrder.length,
      selectedCount: selectedOrder.length,
      leftCount: INITIAL_COUNT + customOrder.length - selectedOrder.length
    };
  }

  function listLeft({ filter = "", offset = 0, limit = PAGE_SIZE } = {}) {
    const cleanFilter = sanitizeFilter(filter);
    const cleanOffset = clampOffset(offset);
    const cleanLimit = clampLimit(limit);

    if (!cleanFilter) {
      return listLeftWithoutFilter(cleanOffset, cleanLimit);
    }

    return listLeftWithFilter(cleanFilter, cleanOffset, cleanLimit);
  }

  function listLeftWithoutFilter(offset, limit) {
    const items = [];
    let matched = 0;

    for (let numericId = 1; numericId <= INITIAL_COUNT && items.length < limit; numericId += 1) {
      const id = String(numericId);

      if (selectedSet.has(id)) {
        continue;
      }

      if (matched >= offset) {
        items.push(id);
      }

      matched += 1;
    }

    for (const id of customOrder) {
      if (items.length >= limit) {
        break;
      }

      if (selectedSet.has(id)) {
        continue;
      }

      if (matched >= offset) {
        items.push(id);
      }

      matched += 1;
    }

    return pageResponse(items, getStateSummary().leftCount, offset);
  }

  function listLeftWithFilter(filter, offset, limit) {
    const items = [];
    const initialMatches = searchIndex.get(filter);

    if (selectedSet.size === 0) {
      const visibleInitial = initialMatches.slice(offset, offset + limit);
      for (const numericId of visibleInitial) {
        items.push(String(numericId));
      }

      let customMatches = 0;
      for (const id of customOrder) {
        if (!matchesFilter(id, filter)) {
          continue;
        }

        const visibleIndex = initialMatches.length + customMatches;
        if (visibleIndex >= offset && items.length < limit) {
          items.push(id);
        }

        customMatches += 1;
      }

      return pageResponse(items, initialMatches.length + customMatches, offset);
    }

    let matched = 0;

    for (const numericId of initialMatches) {
      const id = String(numericId);

      if (selectedSet.has(id)) {
        continue;
      }

      if (matched >= offset && items.length < limit) {
        items.push(id);
      }

      matched += 1;
    }

    for (const id of customOrder) {
      if (selectedSet.has(id) || !matchesFilter(id, filter)) {
        continue;
      }

      if (matched >= offset && items.length < limit) {
        items.push(id);
      }

      matched += 1;
    }

    return pageResponse(items, matched, offset);
  }

  function listSelected({ filter = "", offset = 0, limit = PAGE_SIZE } = {}) {
    const cleanFilter = sanitizeFilter(filter);
    const cleanOffset = clampOffset(offset);
    const cleanLimit = clampLimit(limit);
    const items = [];
    let matched = 0;

    for (const id of selectedOrder) {
      if (!matchesFilter(id, cleanFilter)) {
        continue;
      }

      if (matched >= cleanOffset && items.length < cleanLimit) {
        items.push(id);
      }

      matched += 1;
    }

    return pageResponse(items, matched, cleanOffset);
  }

  function addIds(rawIds) {
    const ids = Array.isArray(rawIds) ? rawIds.slice(0, MAX_ADDITION_BATCH) : [];
    const seenInBatch = new Set();
    const added = [];
    const duplicates = [];
    const invalid = [];

    for (const rawId of ids) {
      const id = normalizeId(rawId);

      if (!id) {
        invalid.push(String(rawId ?? ""));
        continue;
      }

      if (seenInBatch.has(id)) {
        duplicates.push(id);
        continue;
      }

      seenInBatch.add(id);

      if (itemExists(id)) {
        duplicates.push(id);
        continue;
      }

      customIds.add(id);
      customOrder.push(id);
      added.push(id);
    }

    return { added, duplicates, invalid };
  }

  function selectIds(rawIds) {
    const ids = Array.isArray(rawIds) ? rawIds : [];
    const seenInBatch = new Set();
    const selected = [];
    const duplicates = [];
    const missing = [];
    const invalid = [];

    for (const rawId of ids) {
      const id = normalizeId(rawId);

      if (!id) {
        invalid.push(String(rawId ?? ""));
        continue;
      }

      if (seenInBatch.has(id) || selectedSet.has(id)) {
        duplicates.push(id);
        continue;
      }

      seenInBatch.add(id);

      if (!itemExists(id)) {
        missing.push(id);
        continue;
      }

      selectedSet.add(id);
      selectedOrder.push(id);
      selected.push(id);
    }

    return { selected, duplicates, missing, invalid };
  }

  function unselectIds(rawIds) {
    const ids = Array.isArray(rawIds) ? rawIds : [];
    const seenInBatch = new Set();
    const removed = [];
    const missing = [];
    const invalid = [];

    for (const rawId of ids) {
      const id = normalizeId(rawId);

      if (!id) {
        invalid.push(String(rawId ?? ""));
        continue;
      }

      if (seenInBatch.has(id)) {
        continue;
      }

      seenInBatch.add(id);

      if (!selectedSet.has(id)) {
        missing.push(id);
        continue;
      }

      selectedSet.delete(id);
      removed.push(id);
    }

    if (removed.length > 0) {
      const removedSet = new Set(removed);
      selectedOrder = selectedOrder.filter((id) => !removedSet.has(id));
    }

    return { removed, missing, invalid };
  }

  function moveSelected(rawMove) {
    const id = normalizeId(rawMove?.id);
    const beforeId = normalizeId(rawMove?.beforeId);
    const afterId = normalizeId(rawMove?.afterId);
    const targetId = beforeId || afterId;

    if (!id) {
      return { moved: false, reason: "invalid-id" };
    }

    if (!selectedSet.has(id)) {
      return { moved: false, id, reason: "missing-id" };
    }

    if (!targetId || targetId === id) {
      return { moved: true, id, reason: "no-op" };
    }

    if (!selectedSet.has(targetId)) {
      return { moved: false, id, targetId, reason: "missing-target" };
    }

    const nextOrder = selectedOrder.filter((itemId) => itemId !== id);
    const targetIndex = nextOrder.indexOf(targetId);

    if (targetIndex === -1) {
      return { moved: false, id, targetId, reason: "missing-target" };
    }

    const insertIndex = beforeId ? targetIndex : targetIndex + 1;
    nextOrder.splice(insertIndex, 0, id);
    selectedOrder = nextOrder;

    return {
      moved: true,
      id,
      beforeId: beforeId || null,
      afterId: afterId || null
    };
  }

  function applyMutations(rawMutations) {
    const mutations = Array.isArray(rawMutations)
      ? rawMutations.slice(0, MAX_BATCH_MUTATIONS)
      : [];

    return mutations.map((mutation) => {
      if (mutation?.type === "select") {
        return { type: "select", result: selectIds(mutation.ids) };
      }

      if (mutation?.type === "unselect") {
        return { type: "unselect", result: unselectIds(mutation.ids) };
      }

      if (mutation?.type === "move") {
        return { type: "move", result: moveSelected(mutation) };
      }

      return { type: mutation?.type ?? "unknown", error: "unsupported-mutation" };
    });
  }

  function runRead(read, index) {
    const requestId = String(read?.requestId ?? `read-${index}`);
    const payload = {
      filter: read?.filter,
      offset: read?.offset,
      limit: read?.limit
    };

    if (read?.list === "left") {
      return [requestId, listLeft(payload)];
    }

    if (read?.list === "selected") {
      return [requestId, listSelected(payload)];
    }

    return [requestId, { error: "unknown-list", items: [], total: 0, nextOffset: 0, hasMore: false }];
  }

  return {
    addIds,
    applyMutations,
    getStateSummary,
    listLeft,
    listSelected,
    moveSelected,
    runRead,
    selectIds,
    unselectIds
  };
}

module.exports = {
  INITIAL_COUNT,
  MAX_ADDITION_BATCH,
  MAX_BATCH_MUTATIONS,
  MAX_BATCH_READS,
  MAX_ID_LENGTH,
  PAGE_SIZE,
  createStore,
  isInitialId,
  normalizeId
};
