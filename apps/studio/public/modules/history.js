export function createHistory(state, dom, renderCanvas, renderConfigForm, resetConfigPanel, resolveBlock) {
  const history = { past: [], future: [] };
  const api = {
    history,
    pushHistory,
    resetHistory,
    updateHistoryButtons,
    restoreState,
    setDirty,
    serializeFlow
  };

  function snapshotState() {
    return {
      nodes: JSON.parse(JSON.stringify(state.nodes)),
      edges: JSON.parse(JSON.stringify(state.edges)),
      positions: Array.from(state.positions.entries()).map(([id, pos]) => [id, { ...pos }]),
      selectedNodeId: state.selectedNodeId,
      selectedNodeIds: Array.from(state.selectedNodeIds)
    };
  }

  function restoreState(snapshot) {
    state.nodes = snapshot.nodes.map((node) => ({ ...node }));
    state.edges = snapshot.edges.map((edge) => ({ ...edge }));
    state.positions = new Map(snapshot.positions.map(([id, pos]) => [id, { ...pos }]));
    state.selectedNodeId = snapshot.selectedNodeId ?? null;
    state.selectedNodeIds = new Set(snapshot.selectedNodeIds ?? []);
    renderCanvas();
    if (state.selectedNodeId) {
      const node = state.nodes.find((entry) => entry.id === state.selectedNodeId);
      if (node) {
        renderConfigForm(node, resolveBlock(node.blockRef), dom, state, api);
      }
    } else {
      resetConfigPanel();
    }
    updateHistoryButtons();
  }

  function pushHistory() {
    history.past.push(snapshotState());
    history.future = [];
    updateHistoryButtons();
  }

  function resetHistory() {
    history.past = [snapshotState()];
    history.future = [];
    updateHistoryButtons();
  }

  function updateHistoryButtons() {
    if (!dom.undoButton || !dom.redoButton) return;
    dom.undoButton.disabled = history.past.length <= 1;
    dom.redoButton.disabled = history.future.length === 0;
  }

  function setDirty(isDirty) {
    state.dirty = isDirty;
    if (!dom.saveStatus) return;
    dom.saveStatus.textContent = isDirty ? "Unsaved" : "Saved";
    dom.saveStatus.classList.toggle("unsaved", isDirty);
  }

  function serializeFlow() {
    const positions = {};
    for (const [nodeId, position] of state.positions.entries()) {
      positions[nodeId] = { x: position.x, y: position.y };
    }
    return {
      ...state.selectedFlow,
      nodes: state.nodes,
      edges: state.edges,
      settings: {
        ...(state.selectedFlow.settings ?? {}),
        layout: { positions }
      }
    };
  }

  function resolveBlock(blockRef) {
    if (!blockRef) return null;
    const id = blockRef.includes("/") ? blockRef.split("/")[1].split("@")[0] : blockRef;
    return state.blocks.find((block) => block.id === id) ?? null;
  }

  return api;
}
