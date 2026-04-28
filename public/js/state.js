function createPaneState(name) {
  return {
    name,
    filter: "",
    items: [],
    offset: 0,
    total: null,
    loading: false,
    done: false,
    generation: 0
  };
}

export const panes = {
  left: createPaneState("left"),
  selected: createPaneState("selected")
};
