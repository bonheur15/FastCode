export const state = {
  project: null,
  flows: [],
  blocks: [],
  filteredBlocks: [],
  selectedFlow: null,
  nodes: [],
  edges: [],
  positions: new Map(),
  selectedNodeId: null,
  selectedNodeIds: new Set(),
  selectedEdgeId: null,
  dirty: false,
  statusInterval: null
};

export const view = {
  x: 0,
  y: 0,
  scale: 1
};

export const history = {
  past: [],
  future: []
};

export const GRID_SIZE = 20;
