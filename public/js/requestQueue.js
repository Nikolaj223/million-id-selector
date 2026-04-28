import {
  ADDITION_BATCH_MS,
  REALTIME_BATCH_MS,
  RETRY_BACKOFF_BASE_MS,
  RETRY_BACKOFF_MAX_MS
} from "./config.js";
import { normalizeClientId } from "./utils.js";

export class RequestQueue {
  constructor({ onQueueChange, onRealtimeFlush, onAdditionFlush, onError }) {
    this.onQueueChange = onQueueChange;
    this.onRealtimeFlush = onRealtimeFlush;
    this.onAdditionFlush = onAdditionFlush;
    this.onError = onError;
    this.reads = new Map();
    this.selectionChanges = new Map();
    this.moves = new Map();
    this.mutationWaiters = [];
    this.additions = new Map();
    this.additionWaiters = new Map();
    this.readSequence = 0;
    this.realtimeInFlight = false;
    this.additionInFlight = false;
    this.realtimeFailureCount = 0;
    this.additionFailureCount = 0;
    this.nextRealtimeFlushAt = 0;
    this.nextAdditionFlushAt = Date.now() + ADDITION_BATCH_MS;

    window.setInterval(() => this.flushRealtime(), REALTIME_BATCH_MS);
    window.setInterval(() => this.flushAdditions(), ADDITION_BATCH_MS);
    window.setInterval(() => this.onQueueChange?.(), 250);
  }

  get pendingAdditionCount() {
    return this.additions.size;
  }

  get additionSecondsLeft() {
    return Math.max(0, Math.ceil((this.nextAdditionFlushAt - Date.now()) / 1000));
  }

  get realtimeRetrySecondsLeft() {
    return Math.max(0, Math.ceil((this.nextRealtimeFlushAt - Date.now()) / 1000));
  }

  get additionRetrySecondsLeft() {
    return Math.max(0, Math.ceil((this.nextAdditionFlushAt - Date.now()) / 1000));
  }

  enqueueRead(payload) {
    const key = JSON.stringify({
      list: payload.list,
      filter: payload.filter,
      offset: payload.offset,
      limit: payload.limit
    });

    if (!this.reads.has(key)) {
      this.readSequence += 1;
      this.reads.set(key, {
        key,
        payload: { ...payload, requestId: `read-${this.readSequence}` },
        waiters: []
      });
    }

    const entry = this.reads.get(key);
    this.onQueueChange?.();

    return new Promise((resolve, reject) => {
      entry.waiters.push({ resolve, reject });
    });
  }

  enqueueSelection(type, id) {
    const cleanId = normalizeClientId(id);
    if (!cleanId) {
      return Promise.reject(new Error("ID пустой"));
    }

    this.selectionChanges.set(cleanId, { type, id: cleanId });
    this.onQueueChange?.();

    return this.waitForMutationFlush();
  }

  enqueueMove(id, targetId, position) {
    const cleanId = normalizeClientId(id);
    const cleanTargetId = normalizeClientId(targetId);

    if (!cleanId || !cleanTargetId || cleanId === cleanTargetId) {
      return Promise.resolve(null);
    }

    this.moves.set(cleanId, {
      type: "move",
      id: cleanId,
      beforeId: position === "before" ? cleanTargetId : null,
      afterId: position === "after" ? cleanTargetId : null
    });
    this.onQueueChange?.();

    return this.waitForMutationFlush();
  }

  enqueueAddition(id) {
    const cleanId = normalizeClientId(id);

    if (!cleanId) {
      return { id: "", deduped: false, promise: Promise.reject(new Error("ID пустой")) };
    }

    const deduped = this.additions.has(cleanId);

    if (!deduped) {
      this.additions.set(cleanId, cleanId);
    }

    if (!this.additionWaiters.has(cleanId)) {
      this.additionWaiters.set(cleanId, []);
    }

    const promise = new Promise((resolve, reject) => {
      this.additionWaiters.get(cleanId).push({ resolve, reject });
    });

    this.onQueueChange?.();

    return { id: cleanId, deduped, promise };
  }

  waitForMutationFlush() {
    return new Promise((resolve, reject) => {
      this.mutationWaiters.push({ resolve, reject });
    });
  }

  async flushRealtime() {
    if (this.realtimeInFlight || Date.now() < this.nextRealtimeFlushAt) {
      return;
    }

    const readEntries = Array.from(this.reads.values());
    const reads = readEntries.map((entry) => entry.payload);
    const selectionSnapshot = new Map(this.selectionChanges);
    const moveSnapshot = new Map(this.moves);
    const mutations = this.buildMutationBatch(selectionSnapshot, moveSnapshot);

    if (reads.length === 0 && mutations.length === 0) {
      return;
    }

    this.reads.clear();
    this.selectionChanges.clear();
    this.moves.clear();
    const mutationWaiters = this.mutationWaiters;
    this.mutationWaiters = [];
    this.realtimeInFlight = true;
    this.onQueueChange?.();

    try {
      const response = await fetch("/api/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reads, mutations })
      });

      if (!response.ok) {
        throw new Error(`API ${response.status}`);
      }

      this.realtimeFailureCount = 0;
      this.nextRealtimeFlushAt = 0;
      const data = await response.json();

      for (const entry of readEntries) {
        const result = data.reads?.[entry.payload.requestId];
        entry.waiters.forEach((waiter) => waiter.resolve(result));
      }

      mutationWaiters.forEach((waiter) => waiter.resolve(data));
      this.onRealtimeFlush?.(data);
    } catch (error) {
      for (const entry of readEntries) {
        this.requeueRead(entry);
      }

      this.requeueMutations(selectionSnapshot, moveSnapshot, mutationWaiters);
      this.realtimeFailureCount += 1;
      this.nextRealtimeFlushAt = Date.now() + getRetryDelay(this.realtimeFailureCount);
      this.onError?.(error);
    } finally {
      this.realtimeInFlight = false;
      this.onQueueChange?.();
    }
  }

  buildMutationBatch(selectionChanges, moves) {
    const selected = [];
    const unselected = [];

    for (const change of selectionChanges.values()) {
      if (change.type === "select") {
        selected.push(change.id);
      } else if (change.type === "unselect") {
        unselected.push(change.id);
      }
    }

    const mutations = [];
    if (selected.length > 0) {
      mutations.push({ type: "select", ids: selected });
    }
    if (unselected.length > 0) {
      mutations.push({ type: "unselect", ids: unselected });
    }

    for (const move of moves.values()) {
      mutations.push(move);
    }

    return mutations;
  }

  requeueRead(entry) {
    const existing = this.reads.get(entry.key);

    if (existing) {
      existing.waiters.push(...entry.waiters);
      return;
    }

    this.reads.set(entry.key, entry);
  }

  requeueMutations(selectionSnapshot, moveSnapshot, waiters) {
    for (const [id, change] of selectionSnapshot) {
      if (!this.selectionChanges.has(id)) {
        this.selectionChanges.set(id, change);
      }
    }

    for (const [id, move] of moveSnapshot) {
      if (!this.moves.has(id)) {
        this.moves.set(id, move);
      }
    }

    this.mutationWaiters.unshift(...waiters);
  }

  async flushAdditions() {
    if (this.additionInFlight || Date.now() < this.nextAdditionFlushAt) {
      return;
    }

    const ids = Array.from(this.additions.keys());

    if (ids.length === 0) {
      this.nextAdditionFlushAt = Date.now() + ADDITION_BATCH_MS;
      this.onQueueChange?.();
      return;
    }

    const waiterEntries = new Map(this.additionWaiters);
    this.additions.clear();
    this.additionWaiters.clear();
    this.additionInFlight = true;
    this.onQueueChange?.();

    try {
      const response = await fetch("/api/additions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids })
      });

      if (!response.ok) {
        throw new Error(`API ${response.status}`);
      }

      this.additionFailureCount = 0;
      this.nextAdditionFlushAt = Date.now() + ADDITION_BATCH_MS;
      const data = await response.json();
      waiterEntries.forEach((waiters) => {
        waiters.forEach((waiter) => waiter.resolve(data));
      });
      this.onAdditionFlush?.(data);
    } catch (error) {
      this.requeueAdditions(ids, waiterEntries);
      this.additionFailureCount += 1;
      this.nextAdditionFlushAt = Date.now() + getRetryDelay(this.additionFailureCount);
      this.onError?.(error);
    } finally {
      this.additionInFlight = false;
      this.onQueueChange?.();
    }
  }

  requeueAdditions(ids, waiterEntries) {
    for (const id of ids) {
      this.additions.set(id, id);
      const existingWaiters = this.additionWaiters.get(id) ?? [];
      const failedWaiters = waiterEntries.get(id) ?? [];
      this.additionWaiters.set(id, [...failedWaiters, ...existingWaiters]);
    }
  }
}

function getRetryDelay(failureCount) {
  const exponent = Math.max(0, failureCount - 1);
  return Math.min(RETRY_BACKOFF_MAX_MS, RETRY_BACKOFF_BASE_MS * 2 ** exponent);
}
