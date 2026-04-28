export function createDragDropController({ elements, onDrop }) {
  let draggedId = null;

  function bindDragEvents(row, id) {
    row.addEventListener("dragstart", (event) => {
      draggedId = id;
      row.classList.add("dragging");
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", id);
    });

    row.addEventListener("dragend", () => {
      draggedId = null;
      clearDropStyles();
      row.classList.remove("dragging");
    });

    row.addEventListener("dragover", (event) => {
      event.preventDefault();
      const position = getDropPosition(event, row);
      row.classList.toggle("drop-before", position === "before");
      row.classList.toggle("drop-after", position === "after");
    });

    row.addEventListener("dragleave", () => {
      row.classList.remove("drop-before", "drop-after");
    });

    row.addEventListener("drop", (event) => {
      event.preventDefault();
      const movedId = event.dataTransfer.getData("text/plain") || draggedId;
      const position = getDropPosition(event, row);
      clearDropStyles();

      if (!movedId || movedId === id) {
        return;
      }

      onDrop(movedId, id, position);
    });
  }

  function clearDropStyles() {
    elements.selectedRows.querySelectorAll(".drop-before, .drop-after").forEach((row) => {
      row.classList.remove("drop-before", "drop-after");
    });
  }

  return { bindDragEvents };
}

function getDropPosition(event, row) {
  const rect = row.getBoundingClientRect();
  return event.clientY < rect.top + rect.height / 2 ? "before" : "after";
}
