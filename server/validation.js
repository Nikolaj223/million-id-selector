"use strict";

const {
  MAX_ADDITION_BATCH,
  MAX_BATCH_MUTATIONS,
  MAX_BATCH_READS,
  MAX_ID_LENGTH,
  PAGE_SIZE
} = require("./store");

const VALID_LISTS = new Set(["left", "selected"]);
const VALID_MUTATIONS = new Set(["select", "unselect", "move"]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateId(value) {
  const id = String(value ?? "").trim();

  if (!id) {
    return { ok: false, error: "id-empty" };
  }

  if (id.length > MAX_ID_LENGTH) {
    return { ok: false, error: "id-too-long" };
  }

  return { ok: true, value: id };
}

function validateIds(values, fieldName) {
  if (!Array.isArray(values)) {
    return { ok: false, error: `${fieldName}-must-be-array` };
  }

  const ids = [];

  for (const value of values) {
    const id = validateId(value);
    if (!id.ok) {
      return { ok: false, error: id.error };
    }

    ids.push(id.value);
  }

  return { ok: true, value: ids };
}

function normalizeOffset(value) {
  if (value === undefined) {
    return 0;
  }

  const offset = Number(value);
  if (!Number.isFinite(offset) || offset < 0) {
    return null;
  }

  return Math.floor(offset);
}

function normalizeLimit(value) {
  if (value === undefined) {
    return PAGE_SIZE;
  }

  const limit = Number(value);
  if (!Number.isFinite(limit) || limit <= 0) {
    return null;
  }

  return Math.floor(limit);
}

function validateAdditionsBody(body) {
  if (!isPlainObject(body)) {
    return { ok: false, status: 400, error: "body-must-be-object" };
  }

  const ids = validateIds(body.ids, "ids");
  if (!ids.ok) {
    return { ok: false, status: 400, error: ids.error };
  }

  return { ok: true, value: { ids: ids.value.slice(0, MAX_ADDITION_BATCH) } };
}

function validateBatchBody(body) {
  if (!isPlainObject(body)) {
    return { ok: false, status: 400, error: "body-must-be-object" };
  }

  const reads = body.reads === undefined ? [] : body.reads;
  const mutations = body.mutations === undefined ? [] : body.mutations;

  if (!Array.isArray(reads)) {
    return { ok: false, status: 400, error: "reads-must-be-array" };
  }

  if (!Array.isArray(mutations)) {
    return { ok: false, status: 400, error: "mutations-must-be-array" };
  }

  const normalizedReads = [];
  for (const read of reads.slice(0, MAX_BATCH_READS)) {
    const normalized = validateRead(read);
    if (!normalized.ok) {
      return { ok: false, status: 400, error: normalized.error };
    }
    normalizedReads.push(normalized.value);
  }

  const normalizedMutations = [];
  for (const mutation of mutations.slice(0, MAX_BATCH_MUTATIONS)) {
    const normalized = validateMutation(mutation);
    if (!normalized.ok) {
      return { ok: false, status: 400, error: normalized.error };
    }
    normalizedMutations.push(normalized.value);
  }

  return { ok: true, value: { reads: normalizedReads, mutations: normalizedMutations } };
}

function validateRead(read) {
  if (!isPlainObject(read)) {
    return { ok: false, error: "read-must-be-object" };
  }

  if (!VALID_LISTS.has(read.list)) {
    return { ok: false, error: "read-list-invalid" };
  }

  const offset = normalizeOffset(read.offset);
  if (offset === null) {
    return { ok: false, error: "read-offset-invalid" };
  }

  const limit = normalizeLimit(read.limit);
  if (limit === null) {
    return { ok: false, error: "read-limit-invalid" };
  }

  return {
    ok: true,
    value: {
      requestId: read.requestId === undefined ? undefined : String(read.requestId),
      list: read.list,
      filter: String(read.filter ?? "").trim().slice(0, MAX_ID_LENGTH),
      offset,
      limit
    }
  };
}

function validateMutation(mutation) {
  if (!isPlainObject(mutation)) {
    return { ok: false, error: "mutation-must-be-object" };
  }

  if (!VALID_MUTATIONS.has(mutation.type)) {
    return { ok: false, error: "mutation-type-invalid" };
  }

  if (mutation.type === "select" || mutation.type === "unselect") {
    const ids = validateIds(mutation.ids, "mutation-ids");
    if (!ids.ok) {
      return { ok: false, error: ids.error };
    }

    return { ok: true, value: { type: mutation.type, ids: ids.value } };
  }

  const id = validateId(mutation.id);
  if (!id.ok) {
    return { ok: false, error: id.error };
  }

  const beforeId = mutation.beforeId == null ? null : validateId(mutation.beforeId);
  if (beforeId && !beforeId.ok) {
    return { ok: false, error: beforeId.error };
  }

  const afterId = mutation.afterId == null ? null : validateId(mutation.afterId);
  if (afterId && !afterId.ok) {
    return { ok: false, error: afterId.error };
  }

  if (!beforeId && !afterId) {
    return { ok: false, error: "move-target-required" };
  }

  return {
    ok: true,
    value: {
      type: "move",
      id: id.value,
      beforeId: beforeId?.value ?? null,
      afterId: afterId?.value ?? null
    }
  };
}

module.exports = {
  validateAdditionsBody,
  validateBatchBody
};
