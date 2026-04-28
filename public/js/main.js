import { PAGE_SIZE, SEARCH_DEBOUNCE_MS } from "./config.js";
import { elements } from "./dom.js";
import { createDragDropController } from "./dragDrop.js";
import { RequestQueue } from "./requestQueue.js";
import {
  renderAdditionResult,
  renderPane,
  renderQueueState,
  renderStateSummary
} from "./render.js";
import { panes } from "./state.js";

let searchTimer = null;
let refreshTimer = null;
const scrollFrames = { left: null, selected: null };

const queue = new RequestQueue({
  onQueueChange: () => renderQueueState(elements, queue),
  onRealtimeFlush: (data) => {
    renderStateSummary(elements, data.state);
    renderQueueState(elements, queue);
  },
  onAdditionFlush: (data) => {
    renderStateSummary(elements, data.state);
    renderAdditionResult(elements, data);
    scheduleRefreshAll();
  },
  onError: showError
});

const dragDrop = createDragDropController({
  elements,
  onDrop: (movedId, targetId, position) => {
    reorderVisibleSelected(movedId, targetId, position);
    queue.enqueueMove(movedId, targetId, position)
      .then(() => scheduleRefreshSelected())
      .catch(showError);
  }
});

const renderHandlers = {
  onSelect: selectItem,
  onUnselect: unselectItem,
  onBindDrag: dragDrop.bindDragEvents
};

export function boot() {
  bindFilters();
  bindScroll();
  bindAddForm();
  renderPane(elements, panes, "left", renderHandlers);
  renderPane(elements, panes, "selected", renderHandlers);
  renderQueueState(elements, queue);
  loadNext("left");
  loadNext("selected");
}

function loadNext(name) {
  const pane = panes[name];

  if (pane.loading || pane.done) {
    return;
  }

  pane.loading = true;
  renderPane(elements, panes, name, renderHandlers);

  const generation = pane.generation;
  const requestFilter = pane.filter;
  const requestOffset = pane.offset;

  queue.enqueueRead({
    list: name,
    filter: requestFilter,
    offset: requestOffset,
    limit: PAGE_SIZE
  }).then((page) => {
    if (generation !== pane.generation || requestFilter !== pane.filter) {
      return;
    }

    pane.items.push(...(page?.items ?? []));
    pane.offset = page?.nextOffset ?? pane.offset;
    pane.total = page?.total ?? 0;
    pane.done = !page?.hasMore;
  }).catch(showError).finally(() => {
    if (generation === pane.generation) {
      pane.loading = false;
      renderPane(elements, panes, name, renderHandlers);
    }
  });
}

function resetPane(name) {
  const pane = panes[name];
  pane.items = [];
  pane.offset = 0;
  pane.total = null;
  pane.loading = false;
  pane.done = false;
  pane.generation += 1;
  renderPane(elements, panes, name, renderHandlers);
  loadNext(name);
}

function scheduleRefreshAll() {
  window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => {
    resetPane("left");
    resetPane("selected");
  }, 0);
}

function scheduleRefreshSelected() {
  window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => resetPane("selected"), 0);
}

function selectItem(id, row) {
  row.classList.add("is-pending");
  queue.enqueueSelection("select", id)
    .then(() => scheduleRefreshAll())
    .catch(showError);
}

function unselectItem(id, row) {
  row.classList.add("is-pending");
  queue.enqueueSelection("unselect", id)
    .then(() => scheduleRefreshAll())
    .catch(showError);
}

function reorderVisibleSelected(movedId, targetId, position) {
  const pane = panes.selected;
  const fromIndex = pane.items.findIndex((item) => item.id === movedId);
  const targetIndex = pane.items.findIndex((item) => item.id === targetId);

  if (fromIndex === -1 || targetIndex === -1) {
    return;
  }

  const [movedItem] = pane.items.splice(fromIndex, 1);
  const nextTargetIndex = pane.items.findIndex((item) => item.id === targetId);
  const insertIndex = position === "before" ? nextTargetIndex : nextTargetIndex + 1;
  pane.items.splice(insertIndex, 0, movedItem);
  renderPane(elements, panes, "selected", renderHandlers);
}

function showError(error) {
  elements.globalStatus.textContent = `Ошибка: ${error.message}`;
}

function bindFilters() {
  elements.leftFilter.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      panes.left.filter = elements.leftFilter.value.trim();
      resetPane("left");
    }, SEARCH_DEBOUNCE_MS);
  });

  elements.selectedFilter.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      panes.selected.filter = elements.selectedFilter.value.trim();
      resetPane("selected");
    }, SEARCH_DEBOUNCE_MS);
  });
}

function bindScroll() {
  elements.leftScroll.addEventListener("scroll", () => handleScroll("left"));
  elements.selectedScroll.addEventListener("scroll", () => handleScroll("selected"));
}

function handleScroll(name) {
  if (scrollFrames[name]) {
    return;
  }

  scrollFrames[name] = window.requestAnimationFrame(() => {
    scrollFrames[name] = null;
    maybeLoadMore(name);
    renderPane(elements, panes, name, renderHandlers);
  });
}

function maybeLoadMore(name) {
  const shell = name === "left" ? elements.leftScroll : elements.selectedScroll;
  const nearBottom = shell.scrollTop + shell.clientHeight >= shell.scrollHeight - 96;

  if (nearBottom) {
    loadNext(name);
  }
}

function bindAddForm() {
  elements.addForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const rawId = elements.addInput.value;
    const { id, deduped, promise } = queue.enqueueAddition(rawId);

    if (!id) {
      elements.globalStatus.textContent = "Введите ID";
      return;
    }

    elements.addInput.value = "";
    elements.globalStatus.textContent = deduped
      ? `ID ${id} уже есть в очереди`
      : `ID ${id} добавлен в очередь`;

    promise.catch(showError);
  });
}
