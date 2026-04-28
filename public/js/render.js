import { formatCount } from "./utils.js";
import { VIRTUAL_OVERSCAN, VIRTUAL_ROW_HEIGHT, VIRTUALIZE_AFTER } from "./config.js";

export function renderQueueState(elements, queue) {
  const readsQueued = queue.reads.size;
  const mutationsQueued = queue.selectionChanges.size + queue.moves.size;
  const additionsQueued = queue.pendingAdditionCount;

  if (readsQueued > 0 || mutationsQueued > 0) {
    const retry = queue.realtimeRetrySecondsLeft > 0
      ? `, retry через ${queue.realtimeRetrySecondsLeft} с`
      : "";
    elements.globalStatus.textContent = `Очередь: ${readsQueued} чт., ${mutationsQueued} изм.${retry}`;
  } else {
    elements.globalStatus.textContent = "Состояние синхронизировано";
  }

  if (additionsQueued > 0) {
    const retry = queue.additionRetrySecondsLeft > 0 ? "retry" : "отправка";
    elements.addStatus.textContent = `${formatCount(additionsQueued)} ID в очереди, ${retry} через ${queue.additionSecondsLeft} с`;
  } else {
    elements.addStatus.textContent = "Очередь добавления пуста";
  }
}

export function renderStateSummary(elements, state) {
  if (!state) {
    return;
  }

  elements.leftCount.textContent = `${formatCount(state.leftCount)} доступно`;
  elements.selectedCount.textContent = `${formatCount(state.selectedCount)} выбрано`;
}

export function renderPane(elements, panes, name, handlers) {
  const pane = panes[name];
  const tbody = name === "left" ? elements.leftRows : elements.selectedRows;
  tbody.replaceChildren();

  if (pane.items.length === 0 && pane.loading) {
    tbody.appendChild(createMessageRow(name, "Загрузка"));
  } else if (pane.items.length === 0) {
    tbody.appendChild(createMessageRow(name, pane.filter ? "Ничего не найдено" : "Список пуст"));
  } else {
    const windowed = getVisibleWindow(elements, pane, name);

    if (windowed.topHeight > 0) {
      tbody.appendChild(createSpacerRow(name, windowed.topHeight));
    }

    windowed.items.forEach((item) => {
      const row = name === "left"
        ? createLeftRow(item, handlers.onSelect)
        : createSelectedRow(item, handlers);
      tbody.appendChild(row);
    });

    if (windowed.bottomHeight > 0) {
      tbody.appendChild(createSpacerRow(name, windowed.bottomHeight));
    }
  }

  renderPaneFoot(elements, pane, name);
}

function getVisibleWindow(elements, pane, name) {
  if (pane.items.length <= VIRTUALIZE_AFTER) {
    return {
      items: pane.items,
      topHeight: 0,
      bottomHeight: 0
    };
  }

  const shell = name === "left" ? elements.leftScroll : elements.selectedScroll;
  const startIndex = Math.max(0, Math.floor(shell.scrollTop / VIRTUAL_ROW_HEIGHT) - VIRTUAL_OVERSCAN);
  const visibleCount = Math.ceil(shell.clientHeight / VIRTUAL_ROW_HEIGHT) + VIRTUAL_OVERSCAN * 2;
  const endIndex = Math.min(pane.items.length, startIndex + visibleCount);

  return {
    items: pane.items.slice(startIndex, endIndex),
    topHeight: startIndex * VIRTUAL_ROW_HEIGHT,
    bottomHeight: (pane.items.length - endIndex) * VIRTUAL_ROW_HEIGHT
  };
}

function createSpacerRow(name, height) {
  const tr = document.createElement("tr");
  tr.className = "spacer-row";
  const td = document.createElement("td");
  td.colSpan = name === "left" ? 2 : 3;
  td.style.height = `${height}px`;
  tr.appendChild(td);
  return tr;
}

export function renderPaneFoot(elements, pane, name) {
  const foot = name === "left" ? elements.leftFoot : elements.selectedFoot;

  if (pane.loading) {
    foot.textContent = "Загрузка через пакетный запрос";
    return;
  }

  const shown = pane.items.length;
  const total = pane.total;

  if (total === null) {
    foot.textContent = "Ожидание данных";
  } else if (pane.done) {
    foot.textContent = `Показано ${formatCount(shown)} из ${formatCount(total)}`;
  } else {
    foot.textContent = `Показано ${formatCount(shown)} из ${formatCount(total)}, прокрутите дальше`;
  }
}

export function renderAdditionResult(elements, data) {
  const added = data?.added?.length ?? 0;
  const duplicates = data?.duplicates?.length ?? 0;
  const invalid = data?.invalid?.length ?? 0;
  elements.globalStatus.textContent = `Добавлено: ${formatCount(added)}, дубли: ${formatCount(duplicates)}, ошибок: ${formatCount(invalid)}`;
}

function createMessageRow(name, message) {
  const tr = document.createElement("tr");
  tr.className = "empty-row";
  const td = document.createElement("td");
  td.colSpan = name === "left" ? 2 : 3;
  td.textContent = message;
  tr.appendChild(td);
  return tr;
}

function createLeftRow(item, onSelect) {
  const tr = document.createElement("tr");
  tr.dataset.id = item.id;

  const idCell = document.createElement("td");
  idCell.className = "id-cell";
  idCell.textContent = item.id;
  idCell.title = item.id;

  const actionCell = document.createElement("td");
  actionCell.className = "action-column";

  const button = document.createElement("button");
  button.className = "icon-button row-action";
  button.type = "button";
  button.title = "Выбрать";
  button.setAttribute("aria-label", `Выбрать ID ${item.id}`);
  button.textContent = "›";
  button.addEventListener("click", () => onSelect(item.id, tr));

  actionCell.appendChild(button);
  tr.append(idCell, actionCell);
  return tr;
}

function createSelectedRow(item, handlers) {
  const tr = document.createElement("tr");
  tr.dataset.id = item.id;
  tr.draggable = true;

  const dragCell = document.createElement("td");
  dragCell.className = "drag-column";
  const handle = document.createElement("span");
  handle.className = "drag-handle";
  handle.title = "Перетащить";
  handle.textContent = "⋮";
  dragCell.appendChild(handle);

  const idCell = document.createElement("td");
  idCell.className = "id-cell";
  idCell.textContent = item.id;
  idCell.title = item.id;

  const actionCell = document.createElement("td");
  actionCell.className = "action-column";
  const button = document.createElement("button");
  button.className = "icon-button row-action remove-action";
  button.type = "button";
  button.title = "Убрать из выбранных";
  button.setAttribute("aria-label", `Убрать ID ${item.id}`);
  button.textContent = "‹";
  button.addEventListener("click", () => handlers.onUnselect(item.id, tr));

  actionCell.appendChild(button);
  tr.append(dragCell, idCell, actionCell);
  handlers.onBindDrag(tr, item.id);
  return tr;
}
