const statusEl = document.getElementById("status");
const projectCard = document.getElementById("project-card");
const flowList = document.getElementById("flow-list");
const blockList = document.getElementById("block-list");
const flowDetails = document.getElementById("flow-details");
const flowInput = document.getElementById("flow-input");
const flowOutput = document.getElementById("flow-output");
const tracePanel = document.getElementById("trace-panel");
const configPanel = document.getElementById("config-panel");
const runButton = document.getElementById("run-flow");
const nodesEl = document.getElementById("nodes");
const edgesEl = document.getElementById("edges");
const canvasEl = document.getElementById("canvas");
const selectionRect = document.getElementById("selection-rect");
const minimapEl = document.getElementById("minimap");
const contextMenu = document.getElementById("context-menu");
const zoomInButton = document.getElementById("zoom-in");
const zoomOutButton = document.getElementById("zoom-out");
const zoomLevel = document.getElementById("zoom-level");
const fitViewButton = document.getElementById("fit-view");
const autoLayoutButton = document.getElementById("auto-layout");
const saveFlowButton = document.getElementById("save-flow");
const saveStatus = document.getElementById("save-status");
const undoButton = document.getElementById("undo-action");
const redoButton = document.getElementById("redo-action");
const duplicateButton = document.getElementById("duplicate-node");
const deleteButton = document.getElementById("delete-selection");
const toggleLeftButton = document.getElementById("toggle-left");
const toggleRightButton = document.getElementById("toggle-right");
const sidebarEl = document.getElementById("sidebar");
const inspectorEl = document.getElementById("inspector");
const blockSearch = document.getElementById("block-search");
const blockTooltip = document.getElementById("block-tooltip");

const flowCount = document.getElementById("flow-count");
const blockCount = document.getElementById("block-count");
const runtimeMode = document.getElementById("runtime-mode");

const state = {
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
  dirty: false
};

const view = {
  x: 0,
  y: 0,
  scale: 1
};

const GRID_SIZE = 20;
const history = {
  past: [],
  future: []
};

let connectState = null;
let dragState = null;
let selectionState = null;
let panState = null;
let hoverEdgeId = null;

async function fetchJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`Failed to fetch ${path}`);
  return res.json();
}

function setStatus(label) {
  statusEl.textContent = label;
}

async function loadStudio() {
  try {
    setStatus("Syncing…");
    const [project, flows, blocks] = await Promise.all([
      fetchJson("/api/project"),
      fetchJson("/api/flows"),
      fetchJson("/api/blocks")
    ]);

  state.project = project;
  state.flows = flows;
  state.blocks = blocks;
  state.filteredBlocks = blocks;

    projectCard.innerHTML = `
      <div class="card-title">${project.name}</div>
      <div class="card-meta">${project.id} · v${project.version}</div>
    `;

    flowCount.textContent = flows.length;
    blockCount.textContent = blocks.length;
    runtimeMode.textContent = project.runtime?.mode ?? "—";

    renderFlowList();
    renderBlockLibrary();

    setStatus("Online");
  } catch (error) {
    setStatus("Offline");
    projectCard.innerHTML = `<div class="card-title">No connection</div><div class="card-meta">${error.message}</div>`;
  }
}

function renderFlowList() {
  flowList.innerHTML = state.flows
    .map(
      (flow) => `
        <div class="list-item" data-id="${flow.id}">
          <strong>${flow.name}</strong>
          <small>${flow.id}</small>
        </div>
      `
    )
    .join("");

  flowList.querySelectorAll(".list-item").forEach((item) => {
    item.addEventListener("click", async () => {
      flowList.querySelectorAll(".list-item").forEach((node) => node.classList.remove("active"));
      item.classList.add("active");
      await loadFlow(item.dataset.id);
    });
  });
}

function renderBlockLibrary() {
  const grouped = groupBlocks(state.filteredBlocks);
  blockList.innerHTML = Object.entries(grouped)
    .map(([category, blocks]) => renderCategory(category, blocks))
    .join("");

  blockList.querySelectorAll(".category-header").forEach((header) => {
    header.addEventListener("click", () => {
      const section = header.closest(".category");
      section?.classList.toggle("collapsed");
    });
  });

  blockList.querySelectorAll(".list-item").forEach((item) => {
    item.addEventListener("dragstart", (event) => {
      event.dataTransfer?.setData("text/plain", item.dataset.block ?? "");
    });
    item.addEventListener("mouseenter", () => showBlockTooltip(item.dataset.block));
    item.addEventListener("mouseleave", () => hideBlockTooltip());
    item.addEventListener("dblclick", () => {
      const block = state.blocks.find((entry) => entry.id === item.dataset.block);
      if (!block || !state.selectedFlow) return;
      const newNode = {
        id: `node_${Date.now()}`,
        kind: block.kind,
        blockRef: `fastcode/${block.id}@${block.version}`,
        config: {}
      };
      state.nodes.push(newNode);
      const position = getCanvasCenter();
      state.positions.set(newNode.id, { x: snapValue(position.x), y: snapValue(position.y) });
      renderCanvas();
      setSelection(newNode.id);
      setDirty(true);
      pushHistory();
    });
  });
}

function groupBlocks(blocks) {
  return blocks.reduce((acc, block) => {
    const key = (block.category ?? block.kind ?? "Other").toUpperCase();
    acc[key] = acc[key] ?? [];
    acc[key].push(block);
    return acc;
  }, {});
}

function renderCategory(category, blocks) {
  const entries = blocks
    .map(
      (block) => `
        <div class="list-item block-item" data-block="${block.id}" draggable="true">
          <div class="meta">
            <strong>${block.displayName}</strong>
            <small>${block.id} · ${block.kind}</small>
          </div>
          <span class="pill">${block.kind}</span>
        </div>
      `
    )
    .join("");
  return `
    <div class="category">
      <div class="category-header">
        <span>${category}</span>
        <span>${blocks.length}</span>
      </div>
      <div class="category-body">${entries}</div>
    </div>
  `;
}

function showBlockTooltip(blockId) {
  if (!blockTooltip) return;
  const block = state.blocks.find((entry) => entry.id === blockId);
  if (!block) return;
  blockTooltip.innerHTML = `
    <h4>Inputs</h4>
    <div class="schema">${renderSchemaList(block.inputPorts)}</div>
    <h4>Outputs</h4>
    <div class="schema">${renderSchemaList(block.outputPorts)}</div>
  `;
  blockTooltip.style.display = "block";
  document.addEventListener("mousemove", moveTooltip);
}

function hideBlockTooltip() {
  if (!blockTooltip) return;
  blockTooltip.style.display = "none";
  document.removeEventListener("mousemove", moveTooltip);
}

function moveTooltip(event) {
  if (!blockTooltip) return;
  blockTooltip.style.left = `${event.clientX + 12}px`;
  blockTooltip.style.top = `${event.clientY + 12}px`;
}

function renderSchemaList(ports) {
  if (!ports || !Object.keys(ports).length) return "<div>none</div>";
  return Object.entries(ports)
    .map(([name, schema]) => `<div>${name}: ${getSchemaLabel(schema)}</div>`)
    .join("");
}

async function loadFlow(flowId) {
  const flow = await fetchJson(`/api/flows/${flowId}`);
  state.selectedFlow = flow;
  state.nodes = flow.nodes.map((node) => ({ ...node }));
  state.edges = flow.edges.map((edge) => ({ ...edge }));
  state.positions = new Map();
  state.selectedNodeId = null;
  state.selectedNodeIds = new Set();
  state.selectedEdgeId = null;
  loadLayout(flow);
  renderCanvas();
  setDirty(false);
  flowDetails.innerHTML = `
    <div class="card-title">${flow.name}</div>
    <div class="card-meta">${flow.nodes.length} nodes · ${flow.edges.length} edges</div>
  `;
  if (configPanel) {
    configPanel.innerHTML = `
      <div class="card-title">Configuration</div>
      <div class="card-meta">Select a node to edit settings.</div>
    `;
  }
  resetHistory();
}

function loadLayout(flow) {
  const layout = flow.settings?.layout?.positions ?? null;
  if (layout && typeof layout === "object") {
    for (const [nodeId, position] of Object.entries(layout)) {
      if (position && typeof position === "object") {
        state.positions.set(nodeId, { x: Number(position.x ?? 80), y: Number(position.y ?? 80) });
      }
    }
  }
  if (!state.positions.size) {
    layoutNodes();
  }
  updateView();
}

function layoutNodes() {
  const columns = {
    input: 0,
    process: 1,
    control: 1,
    output: 2
  };
  const spacingX = 260;
  const spacingY = 140;
  const columnCounts = new Map();
  for (const node of state.nodes) {
    const column = columns[node.kind] ?? 1;
    const count = (columnCounts.get(column) ?? 0) + 1;
    columnCounts.set(column, count);
    const x = 80 + column * spacingX;
    const y = 80 + (count - 1) * spacingY;
    state.positions.set(node.id, { x, y });
  }
  view.x = 0;
  view.y = 0;
  view.scale = 1;
  updateView();
}

function renderCanvas() {
  nodesEl.innerHTML = "";
  edgesEl.innerHTML = "";
  for (const node of state.nodes) {
    const position = state.positions.get(node.id) ?? { x: 80, y: 80 };
    const block = resolveBlock(node.blockRef);
    const nodeEl = document.createElement("div");
    const selected = state.selectedNodeIds.has(node.id);
    nodeEl.className = `node${selected ? " selected" : ""}`;
    nodeEl.style.left = `${position.x}px`;
    nodeEl.style.top = `${position.y}px`;
    nodeEl.dataset.node = node.id;
    nodeEl.innerHTML = `
      <div class="node-header">
        <div class="node-title">${block?.displayName ?? node.blockRef}</div>
        <div class="node-kind">${node.kind}</div>
      </div>
      <div class="ports">
        ${renderPorts(block?.inputPorts ?? {}, "input")}
        ${renderPorts(block?.outputPorts ?? {}, "output")}
      </div>
      <code>${node.blockRef}</code>
    `;
    nodeEl.addEventListener("mousedown", (event) => startDrag(event, node.id));
    nodeEl.addEventListener("click", (event) => setSelection(node.id, event));
    nodesEl.appendChild(nodeEl);
  }
  drawEdges();
  renderMinimap();
}

function renderPorts(ports, type) {
  return Object.keys(ports)
    .map((port) => {
      const label = getSchemaLabel(ports[port]);
      return `
        <div class="port ${type}" data-port="${port}" data-kind="${type}">
          ${type === "input" ? `<span class="dot" data-port-dot="${port}" data-kind="${type}"></span>` : ""}
          <span>${port}</span>
          <span class="badge">${label}</span>
          ${type === "output" ? `<span class="dot" data-port-dot="${port}" data-kind="${type}"></span>` : ""}
        </div>
      `;
    })
    .join("");
}

function filterBlocks() {
  const query = (blockSearch?.value ?? "").toLowerCase();
  if (!query) {
    state.filteredBlocks = state.blocks;
    renderBlockLibrary();
    return;
  }
  state.filteredBlocks = state.blocks.filter((block) => {
    const haystack = `${block.displayName} ${block.id} ${block.kind}`.toLowerCase();
    return haystack.includes(query);
  });
  renderBlockLibrary();
}

function resolveBlock(blockRef) {
  if (!blockRef) return null;
  const id = blockRef.includes("/") ? blockRef.split("/")[1].split("@")[0] : blockRef;
  return state.blocks.find((block) => block.id === id) ?? null;
}

function getSchemaLabel(schema) {
  if (!schema) return "any";
  if (schema.$ref) {
    const ref = schema.$ref.split("/").pop() ?? schema.$ref;
    return ref.replace(".schema.json", "");
  }
  if (Array.isArray(schema.type)) {
    return schema.type.join("|");
  }
  return schema.type ?? "any";
}

function getPortSchema(nodeId, port, kind) {
  const node = state.nodes.find((entry) => entry.id === nodeId);
  if (!node) return null;
  const block = resolveBlock(node.blockRef);
  if (!block) return null;
  return kind === "input" ? block.inputPorts?.[port] : block.outputPorts?.[port];
}

function isCompatible(outputSchema, inputSchema) {
  if (!inputSchema || !outputSchema) return true;
  const inputType = inputSchema.type ?? null;
  const outputType = outputSchema.type ?? null;
  if (!inputType || !outputType) return true;
  const inputTypes = Array.isArray(inputType) ? inputType : [inputType];
  const outputTypes = Array.isArray(outputType) ? outputType : [outputType];
  return outputTypes.some((type) => inputTypes.includes(type));
}

function clearPortHighlights() {
  nodesEl.querySelectorAll(".port.invalid").forEach((el) => el.classList.remove("invalid"));
}

function setPortHighlight(nodeId, port, invalid) {
  if (!nodeId) return;
  const portEl = nodesEl.querySelector(`[data-node="${nodeId}"] [data-port="${port}"]`);
  if (!portEl) return;
  portEl.classList.toggle("invalid", invalid);
}

function drawEdges(preview) {
  edgesEl.innerHTML = "";
  const canvasRect = canvasEl.getBoundingClientRect();
  for (const edge of state.edges) {
    const from = findPortPosition(edge.from.node, edge.from.port, "output", canvasRect);
    const to = findPortPosition(edge.to.node, edge.to.port, "input", canvasRect);
    if (!from || !to) continue;
    const path = renderEdgePath(from, to, false, null, edge.id === state.selectedEdgeId);
    path.dataset.edge = edge.id;
    path.classList.add("edge-path");
    path.addEventListener("mouseenter", () => {
      hoverEdgeId = edge.id;
      path.classList.add("hovered");
    });
    path.addEventListener("mouseleave", () => {
      hoverEdgeId = null;
      path.classList.remove("hovered");
    });
    path.addEventListener("click", (event) => {
      event.stopPropagation();
      state.selectedEdgeId = edge.id;
      state.selectedNodeIds.clear();
      state.selectedNodeId = null;
      renderCanvas();
    });
    edgesEl.appendChild(path);
  }
  if (preview) {
    edgesEl.appendChild(renderEdgePath(preview.from, preview.to, true, preview.color));
  }
}

function renderEdgePath(from, to, preview = false, color, selected = false) {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  const dx = Math.max(80, Math.abs(to.x - from.x) * 0.5);
  const d = `M ${from.x} ${from.y} C ${from.x + dx} ${from.y}, ${to.x - dx} ${to.y}, ${to.x} ${to.y}`;
  path.setAttribute("d", d);
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", selected ? "#21506d" : color ?? (preview ? "#21506d" : "#2b2b2b"));
  path.setAttribute("stroke-width", selected ? "2.8" : preview ? "2.5" : "2");
  path.setAttribute("stroke-opacity", preview ? "0.6" : "0.4");
  path.style.pointerEvents = "stroke";
  return path;
}

function findPortPosition(nodeId, port, kind, canvasRect) {
  const nodeEl = nodesEl.querySelector(`[data-node="${nodeId}"]`);
  if (!nodeEl) return null;
  const portEl = nodeEl.querySelector(`[data-port="${port}"] [data-port-dot][data-kind="${kind}"]`);
  if (!portEl) return null;
  const rect = portEl.getBoundingClientRect();
  return {
    x: rect.left - canvasRect.left + rect.width / 2,
    y: rect.top - canvasRect.top + rect.height / 2
  };
}

function startDrag(event, nodeId) {
  if (event.target?.dataset?.portDot) {
    startConnect(event, nodeId, event.target.dataset.portDot, event.target.dataset.kind);
    return;
  }
  if (!state.selectedNodeIds.has(nodeId)) {
    setSelection(nodeId, event);
  }
  const selectedIds = Array.from(state.selectedNodeIds);
  dragState = {
    nodeId,
    nodeIds: selectedIds.length ? selectedIds : [nodeId],
    startX: event.clientX,
    startY: event.clientY,
    origins: selectedIds.length
      ? selectedIds.map((id) => ({ id, pos: state.positions.get(id) }))
      : [{ id: nodeId, pos: state.positions.get(nodeId) }]
  };
  document.addEventListener("mousemove", onDrag);
  document.addEventListener("mouseup", stopDrag);
}

function onDrag(event) {
  if (!dragState) return;
  if (dragState.nodeIds.length > 1) {
    nodesEl.classList.add("dragging");
  }
  const dx = (event.clientX - dragState.startX) / view.scale;
  const dy = (event.clientY - dragState.startY) / view.scale;
  for (const entry of dragState.origins) {
    if (!entry.pos) continue;
    state.positions.set(entry.id, {
      x: snapValue(entry.pos.x + dx),
      y: snapValue(entry.pos.y + dy)
    });
  }
  setDirty(true);
  renderCanvas();
}

function stopDrag() {
  if (dragState) {
    pushHistory();
  }
  nodesEl.classList.remove("dragging");
  dragState = null;
  document.removeEventListener("mousemove", onDrag);
  document.removeEventListener("mouseup", stopDrag);
}

function startConnect(event, nodeId, port, kind) {
  if (kind !== "output") return;
  event.stopPropagation();
  const canvasRect = canvasEl.getBoundingClientRect();
  const from = findPortPosition(nodeId, port, "output", canvasRect);
  connectState = { nodeId, port, from };
  document.addEventListener("mousemove", onConnectMove);
  document.addEventListener("mouseup", onConnectEnd);
}

function onConnectMove(event) {
  if (!connectState) return;
  const canvasRect = canvasEl.getBoundingClientRect();
  const to = {
    x: event.clientX - canvasRect.left,
    y: event.clientY - canvasRect.top
  };
  clearPortHighlights();
  const target = document.elementFromPoint(event.clientX, event.clientY);
  let previewColor = "#21506d";
  if (target?.dataset?.portDot && target.dataset.kind === "input") {
    const nodeEl = target.closest(".node");
    const inputSchema = getPortSchema(nodeEl?.dataset?.node, target.dataset.portDot, "input");
    const outputSchema = getPortSchema(connectState.nodeId, connectState.port, "output");
    const valid = isCompatible(outputSchema, inputSchema);
    previewColor = valid ? "#21506d" : "#b42318";
    setPortHighlight(nodeEl?.dataset?.node, target.dataset.portDot, !valid);
  }
  drawEdges({ from: connectState.from, to, color: previewColor });
}

function onConnectEnd(event) {
  if (!connectState) return;
  const target = event.target;
  if (target?.dataset?.portDot && target.dataset.kind === "input") {
    const nodeEl = target.closest(".node");
    if (nodeEl) {
      const inputSchema = getPortSchema(nodeEl.dataset.node, target.dataset.portDot, "input");
      const outputSchema = getPortSchema(connectState.nodeId, connectState.port, "output");
      const valid = isCompatible(outputSchema, inputSchema);
      if (!valid) {
        connectState = null;
        clearPortHighlights();
        document.removeEventListener("mousemove", onConnectMove);
        document.removeEventListener("mouseup", onConnectEnd);
        renderCanvas();
        return;
      }
      state.edges.push({
        id: `edge_${Date.now()}`,
        from: { node: connectState.nodeId, port: connectState.port },
        to: { node: nodeEl.dataset.node, port: target.dataset.portDot }
      });
      setDirty(true);
      pushHistory();
    }
  }
  connectState = null;
  clearPortHighlights();
  document.removeEventListener("mousemove", onConnectMove);
  document.removeEventListener("mouseup", onConnectEnd);
  renderCanvas();
}

function setSelection(nodeId, event) {
  const isMulti = Boolean(event?.shiftKey);
  if (!isMulti) {
    state.selectedNodeIds.clear();
  }
  if (state.selectedNodeIds.has(nodeId)) {
    if (isMulti) {
      state.selectedNodeIds.delete(nodeId);
    }
  } else {
    state.selectedNodeIds.add(nodeId);
  }
  state.selectedNodeId = nodeId;
  state.selectedEdgeId = null;
  const node = state.nodes.find((entry) => entry.id === nodeId);
  if (!node) return;
  const block = resolveBlock(node.blockRef);
  flowDetails.innerHTML = `
    <div class="card-title">${block?.displayName ?? node.blockRef}</div>
    <div class="card-meta">${node.kind} · ${node.id}</div>
  `;
  renderConfigForm(node, block);
  renderCanvas();
}

function renderConfigForm(node, block) {
  if (!configPanel) return;
  if (!block?.configSchema?.properties) {
    configPanel.innerHTML = `
      <div class="card-title">Configuration</div>
      <div class="card-meta">No configurable fields for this block.</div>
    `;
    return;
  }
  const fields = Object.entries(block.configSchema.properties)
    .map(([key, schema]) => renderField(node, key, schema))
    .join("");
  configPanel.innerHTML = `
    <div class="card-title">Configuration</div>
    ${fields || `<div class="card-meta">No configurable fields for this block.</div>`}
  `;
  configPanel.querySelectorAll("[data-config-key]").forEach((input) => {
    input.addEventListener("change", (event) => {
      const target = event.target;
      if (!target) return;
      const key = target.dataset.configKey;
      const type = target.dataset.configType;
      const value = parseFieldValue(target.value, type);
      node.config = { ...(node.config ?? {}), [key]: value };
      setDirty(true);
      pushHistory();
    });
  });
}

function renderField(node, key, schema) {
  const type = schema?.type ?? "string";
  const value = node.config?.[key];
  if (type === "boolean") {
    return `
      <div class="field">
        <label>${key}</label>
        <select data-config-key="${key}" data-config-type="boolean">
          <option value="true" ${value === true ? "selected" : ""}>true</option>
          <option value="false" ${value === false ? "selected" : ""}>false</option>
        </select>
      </div>
    `;
  }
  if (type === "number") {
    return `
      <div class="field">
        <label>${key}</label>
        <input type="number" data-config-key="${key}" data-config-type="number" value="${value ?? ""}" />
      </div>
    `;
  }
  if (type === "object") {
    return `
      <div class="field">
        <label>${key}</label>
        <textarea rows="4" data-config-key="${key}" data-config-type="object">${value ? JSON.stringify(value, null, 2) : "{}"}</textarea>
      </div>
    `;
  }
  return `
    <div class="field">
      <label>${key}</label>
      <input type="text" data-config-key="${key}" data-config-type="string" value="${value ?? ""}" />
    </div>
  `;
}

function parseFieldValue(value, type) {
  if (type === "number") return Number(value);
  if (type === "boolean") return value === "true";
  if (type === "object") {
    try {
      return JSON.parse(value || "{}");
    } catch {
      return {};
    }
  }
  return value;
}

function getCanvasCenter() {
  const rect = canvasEl.getBoundingClientRect();
  return {
    x: (rect.width / 2 - view.x) / view.scale,
    y: (rect.height / 2 - view.y) / view.scale
  };
}

function updateView() {
  nodesEl.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  edgesEl.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  zoomLevel.textContent = `${Math.round(view.scale * 100)}%`;
}

function snapValue(value) {
  return Math.round(value / GRID_SIZE) * GRID_SIZE;
}

function zoomToFit() {
  if (!state.nodes.length) return;
  const canvasRect = canvasEl.getBoundingClientRect();
  let bounds = null;
  for (const node of state.nodes) {
    const nodeEl = nodesEl.querySelector(`[data-node="${node.id}"]`);
    if (!nodeEl) continue;
    const rect = nodeEl.getBoundingClientRect();
    const left = rect.left - canvasRect.left;
    const top = rect.top - canvasRect.top;
    const right = rect.right - canvasRect.left;
    const bottom = rect.bottom - canvasRect.top;
    if (!bounds) {
      bounds = { left, top, right, bottom };
    } else {
      bounds.left = Math.min(bounds.left, left);
      bounds.top = Math.min(bounds.top, top);
      bounds.right = Math.max(bounds.right, right);
      bounds.bottom = Math.max(bounds.bottom, bottom);
    }
  }
  if (!bounds) return;
  const padding = 80;
  const width = bounds.right - bounds.left + padding * 2;
  const height = bounds.bottom - bounds.top + padding * 2;
  const scaleX = canvasRect.width / width;
  const scaleY = canvasRect.height / height;
  view.scale = Math.min(1.4, Math.max(0.5, Math.min(scaleX, scaleY)));
  view.x = canvasRect.width / 2 - ((bounds.left + bounds.right) / 2);
  view.y = canvasRect.height / 2 - ((bounds.top + bounds.bottom) / 2);
  updateView();
  drawEdges();
}

function renderMinimap() {
  if (!minimapEl) return;
  minimapEl.innerHTML = "";
  const width = minimapEl.clientWidth || 180;
  const height = minimapEl.clientHeight || 120;
  const nodeWidth = 180;
  const nodeHeight = 120;
  if (!state.nodes.length) return;
  let bounds = null;
  for (const node of state.nodes) {
    const pos = state.positions.get(node.id) ?? { x: 0, y: 0 };
    const left = pos.x;
    const top = pos.y;
    const right = pos.x + nodeWidth;
    const bottom = pos.y + nodeHeight;
    if (!bounds) {
      bounds = { left, top, right, bottom };
    } else {
      bounds.left = Math.min(bounds.left, left);
      bounds.top = Math.min(bounds.top, top);
      bounds.right = Math.max(bounds.right, right);
      bounds.bottom = Math.max(bounds.bottom, bottom);
    }
  }
  if (!bounds) return;
  const padding = 40;
  const totalWidth = bounds.right - bounds.left + padding * 2;
  const totalHeight = bounds.bottom - bounds.top + padding * 2;
  const scale = Math.min(width / totalWidth, height / totalHeight);
  const offsetX = (width - totalWidth * scale) / 2;
  const offsetY = (height - totalHeight * scale) / 2;

  const svgNS = "http://www.w3.org/2000/svg";
  for (const node of state.nodes) {
    const pos = state.positions.get(node.id) ?? { x: 0, y: 0 };
    const rect = document.createElementNS(svgNS, "rect");
    rect.setAttribute("x", String(offsetX + (pos.x - bounds.left + padding) * scale));
    rect.setAttribute("y", String(offsetY + (pos.y - bounds.top + padding) * scale));
    rect.setAttribute("width", String(nodeWidth * scale));
    rect.setAttribute("height", String(nodeHeight * scale));
    rect.setAttribute("rx", "4");
    rect.setAttribute("fill", state.selectedNodeIds.has(node.id) ? "#21506d" : "#9aa9b2");
    rect.setAttribute("opacity", state.selectedNodeIds.has(node.id) ? "0.7" : "0.4");
    minimapEl.appendChild(rect);
  }

  const canvasRect = canvasEl.getBoundingClientRect();
  const viewLeft = (-view.x) / view.scale;
  const viewTop = (-view.y) / view.scale;
  const viewRight = (canvasRect.width - view.x) / view.scale;
  const viewBottom = (canvasRect.height - view.y) / view.scale;
  const viewport = document.createElementNS(svgNS, "rect");
  viewport.setAttribute("x", String(offsetX + (viewLeft - bounds.left + padding) * scale));
  viewport.setAttribute("y", String(offsetY + (viewTop - bounds.top + padding) * scale));
  viewport.setAttribute("width", String((viewRight - viewLeft) * scale));
  viewport.setAttribute("height", String((viewBottom - viewTop) * scale));
  viewport.setAttribute("fill", "none");
  viewport.setAttribute("stroke", "#21506d");
  viewport.setAttribute("stroke-width", "1");
  minimapEl.appendChild(viewport);
}

canvasEl.addEventListener("mousedown", (event) => {
  if (event.target.closest(".node")) return;
  if (event.shiftKey) {
    startSelectionBox(event);
    return;
  }
  hideContextMenu();
  state.selectedNodeIds.clear();
  state.selectedNodeId = null;
  state.selectedEdgeId = null;
  renderCanvas();
  panState = { startX: event.clientX, startY: event.clientY, originX: view.x, originY: view.y };
  document.addEventListener("mousemove", onPan);
  document.addEventListener("mouseup", stopPan);
});

canvasEl.addEventListener("dragover", (event) => {
  event.preventDefault();
});

canvasEl.addEventListener("drop", (event) => {
  event.preventDefault();
  const blockId = event.dataTransfer?.getData("text/plain");
  if (!blockId || !state.selectedFlow) return;
  const block = state.blocks.find((entry) => entry.id === blockId);
  if (!block) return;
  const rect = canvasEl.getBoundingClientRect();
  const x = (event.clientX - rect.left - view.x) / view.scale;
  const y = (event.clientY - rect.top - view.y) / view.scale;
  const newNode = {
    id: `node_${Date.now()}`,
    kind: block.kind,
    blockRef: `fastcode/${block.id}@${block.version}`,
    config: {}
  };
  state.nodes.push(newNode);
  state.positions.set(newNode.id, { x: snapValue(x), y: snapValue(y) });
  renderCanvas();
  setSelection(newNode.id);
  setDirty(true);
  pushHistory();
});

function onPan(event) {
  if (!panState) return;
  view.x = panState.originX + (event.clientX - panState.startX);
  view.y = panState.originY + (event.clientY - panState.startY);
  updateView();
  drawEdges();
  renderMinimap();
}

function stopPan() {
  panState = null;
  document.removeEventListener("mousemove", onPan);
  document.removeEventListener("mouseup", stopPan);
}

function startSelectionBox(event) {
  const canvasRect = canvasEl.getBoundingClientRect();
  const startX = event.clientX - canvasRect.left;
  const startY = event.clientY - canvasRect.top;
  selectionState = { startX, startY };
  selectionRect.style.display = "block";
  selectionRect.style.left = `${startX}px`;
  selectionRect.style.top = `${startY}px`;
  selectionRect.style.width = "0px";
  selectionRect.style.height = "0px";
  document.addEventListener("mousemove", onSelectionMove);
  document.addEventListener("mouseup", endSelectionBox);
}

function onSelectionMove(event) {
  if (!selectionState) return;
  const canvasRect = canvasEl.getBoundingClientRect();
  const currentX = event.clientX - canvasRect.left;
  const currentY = event.clientY - canvasRect.top;
  const left = Math.min(selectionState.startX, currentX);
  const top = Math.min(selectionState.startY, currentY);
  const width = Math.abs(currentX - selectionState.startX);
  const height = Math.abs(currentY - selectionState.startY);
  selectionRect.style.left = `${left}px`;
  selectionRect.style.top = `${top}px`;
  selectionRect.style.width = `${width}px`;
  selectionRect.style.height = `${height}px`;
}

function endSelectionBox(event) {
  if (!selectionState) return;
  const canvasRect = canvasEl.getBoundingClientRect();
  const endX = event.clientX - canvasRect.left;
  const endY = event.clientY - canvasRect.top;
  const left = Math.min(selectionState.startX, endX);
  const top = Math.min(selectionState.startY, endY);
  const right = Math.max(selectionState.startX, endX);
  const bottom = Math.max(selectionState.startY, endY);
  state.selectedNodeIds.clear();
  for (const node of state.nodes) {
    const bounds = getNodeWorldBounds(node.id, canvasRect);
    if (!bounds) continue;
    if (bounds.left < right && bounds.right > left && bounds.top < bottom && bounds.bottom > top) {
      state.selectedNodeIds.add(node.id);
      state.selectedNodeId = node.id;
    }
  }
  selectionRect.style.display = "none";
  selectionRect.style.width = "0px";
  selectionRect.style.height = "0px";
  selectionState = null;
  document.removeEventListener("mousemove", onSelectionMove);
  document.removeEventListener("mouseup", endSelectionBox);
  renderCanvas();
}

function getNodeWorldBounds(nodeId, canvasRect) {
  const nodeEl = nodesEl.querySelector(`[data-node="${nodeId}"]`);
  if (!nodeEl) return null;
  const rect = nodeEl.getBoundingClientRect();
  return {
    left: rect.left - canvasRect.left,
    top: rect.top - canvasRect.top,
    right: rect.right - canvasRect.left,
    bottom: rect.bottom - canvasRect.top
  };
}

zoomInButton.addEventListener("click", () => {
  view.scale = Math.min(1.6, view.scale + 0.1);
  updateView();
  drawEdges();
  renderMinimap();
});

zoomOutButton.addEventListener("click", () => {
  view.scale = Math.max(0.6, view.scale - 0.1);
  updateView();
  drawEdges();
  renderMinimap();
});

fitViewButton.addEventListener("click", () => {
  zoomToFit();
});

autoLayoutButton.addEventListener("click", () => {
  layoutNodes();
  renderCanvas();
  setDirty(true);
  pushHistory();
});

saveFlowButton.addEventListener("click", async () => {
  if (!state.selectedFlow) return;
  const payload = serializeFlow();
  try {
    await fetch(`/api/flows/${state.selectedFlow.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    setDirty(false);
  } catch (_error) {
    saveStatus.textContent = "Save failed";
    saveStatus.classList.add("unsaved");
  }
});

toggleLeftButton.addEventListener("click", () => {
  sidebarEl.classList.toggle("hidden");
  document.body.querySelector(".workspace")?.classList.toggle("hide-left");
});

toggleRightButton.addEventListener("click", () => {
  inspectorEl.classList.toggle("hidden");
  document.body.querySelector(".workspace")?.classList.toggle("hide-right");
});

duplicateButton.addEventListener("click", () => {
  duplicateSelection();
});

deleteButton.addEventListener("click", () => {
  deleteSelection();
});

undoButton.addEventListener("click", () => {
  if (history.past.length <= 1) return;
  const current = history.past.pop();
  if (current) history.future.unshift(current);
  const previous = history.past[history.past.length - 1];
  if (previous) restoreState(previous);
});

redoButton.addEventListener("click", () => {
  if (!history.future.length) return;
  const next = history.future.shift();
  if (!next) return;
  history.past.push(next);
  restoreState(next);
});

runButton.addEventListener("click", async () => {
  if (!state.selectedFlow) {
    flowOutput.textContent = "Select a flow to run.";
    return;
  }
  try {
    const input = JSON.parse(flowInput.value || "{}");
    const res = await fetch(`/api/flows/${state.selectedFlow.id}/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ input })
    });
    const raw = await res.text();
    let data = null;
    try {
      data = JSON.parse(raw);
    } catch {
      data = { error: raw || "Non-JSON response" };
    }
    flowOutput.textContent = JSON.stringify(data.outputs ?? data, null, 2);
    if (Array.isArray(data.traces)) {
      tracePanel.innerHTML = data.traces
        .map(
          (trace) => `
            <div class="list-item">
              <strong>${trace.blockRef}</strong>
              <small>${trace.status} · ${Math.max(0, (trace.endedAt ?? trace.startedAt) - trace.startedAt)}ms</small>
            </div>
          `
        )
        .join("");
    }
  } catch (error) {
    flowOutput.textContent = error.message;
  }
});

window.addEventListener("resize", () => {
  drawEdges();
});

blockSearch?.addEventListener("input", () => {
  filterBlocks();
});

canvasEl.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  const targetNode = event.target.closest(".node");
  const targetEdge = event.target.closest(".edge-path");
  if (targetNode) {
    const nodeId = targetNode.dataset.node;
    if (nodeId) {
      state.selectedNodeIds = new Set([nodeId]);
      state.selectedNodeId = nodeId;
      state.selectedEdgeId = null;
      renderCanvas();
      showContextMenu(event.clientX, event.clientY, [
        { label: "Focus node", action: () => focusNode(nodeId) },
        { label: "Duplicate node", action: () => duplicateSelection() },
        { label: "Delete node", action: () => deleteSelection() }
      ]);
      return;
    }
  }
  if (targetEdge) {
    const edgeId = targetEdge.dataset.edge;
    if (edgeId) {
      state.selectedEdgeId = edgeId;
      state.selectedNodeIds.clear();
      state.selectedNodeId = null;
      renderCanvas();
      showContextMenu(event.clientX, event.clientY, [
        { label: "Delete edge", action: () => deleteSelection() }
      ]);
      return;
    }
  }
  hideContextMenu();
});

window.addEventListener("keydown", (event) => {
  if (event.target && ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName)) return;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "d") {
    event.preventDefault();
    duplicateSelection();
  }
  if (event.key === "Delete" || event.key === "Backspace") {
    event.preventDefault();
    deleteSelection();
  }
});

loadStudio();
updateView();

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

function setDirty(isDirty) {
  state.dirty = isDirty;
  saveStatus.textContent = isDirty ? "Unsaved" : "Saved";
  saveStatus.classList.toggle("unsaved", isDirty);
}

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
      renderConfigForm(node, resolveBlock(node.blockRef));
    }
  } else if (configPanel) {
    configPanel.innerHTML = `
      <div class="card-title">Configuration</div>
      <div class="card-meta">Select a node to edit settings.</div>
    `;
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
  if (!undoButton || !redoButton) return;
  undoButton.disabled = history.past.length <= 1;
  redoButton.disabled = history.future.length === 0;
}

function deleteSelection() {
  if (state.selectedEdgeId) {
    state.edges = state.edges.filter((edge) => edge.id !== state.selectedEdgeId);
    state.selectedEdgeId = null;
    setDirty(true);
    pushHistory();
    renderCanvas();
    return;
  }
  if (!state.selectedNodeIds.size) return;
  const selectedIds = new Set(state.selectedNodeIds);
  state.nodes = state.nodes.filter((node) => !selectedIds.has(node.id));
  state.edges = state.edges.filter((edge) => !selectedIds.has(edge.from.node) && !selectedIds.has(edge.to.node));
  for (const id of selectedIds) {
    state.positions.delete(id);
  }
  state.selectedNodeIds.clear();
  state.selectedNodeId = null;
  setDirty(true);
  pushHistory();
  renderCanvas();
}

function duplicateSelection() {
  if (!state.selectedNodeIds.size) return;
  const selectedIds = Array.from(state.selectedNodeIds);
  const idMap = new Map();
  const newNodes = [];
  for (const id of selectedIds) {
    const node = state.nodes.find((entry) => entry.id === id);
    if (!node) continue;
    const newId = `node_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    idMap.set(id, newId);
    newNodes.push({
      ...JSON.parse(JSON.stringify(node)),
      id: newId
    });
    const pos = state.positions.get(id) ?? { x: 0, y: 0 };
    state.positions.set(newId, { x: pos.x + 40, y: pos.y + 40 });
  }
  const newEdges = [];
  for (const edge of state.edges) {
    if (idMap.has(edge.from.node) && idMap.has(edge.to.node)) {
      newEdges.push({
        id: `edge_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        from: { node: idMap.get(edge.from.node), port: edge.from.port },
        to: { node: idMap.get(edge.to.node), port: edge.to.port }
      });
    }
  }
  state.nodes = [...state.nodes, ...newNodes];
  state.edges = [...state.edges, ...newEdges];
  state.selectedNodeIds = new Set(newNodes.map((node) => node.id));
  state.selectedNodeId = newNodes[0]?.id ?? null;
  setDirty(true);
  pushHistory();
  renderCanvas();
}

function focusNode(nodeId) {
  const pos = state.positions.get(nodeId);
  if (!pos) return;
  const canvasRect = canvasEl.getBoundingClientRect();
  view.x = canvasRect.width / 2 - pos.x * view.scale;
  view.y = canvasRect.height / 2 - pos.y * view.scale;
  updateView();
  drawEdges();
}

function showContextMenu(x, y, items) {
  if (!contextMenu) return;
  contextMenu.innerHTML = items
    .map(
      (item, idx) =>
        `<button data-context-index="${idx}" type="button">${item.label}</button>`
    )
    .join("");
  const rect = canvasEl.getBoundingClientRect();
  contextMenu.style.left = `${x - rect.left}px`;
  contextMenu.style.top = `${y - rect.top}px`;
  contextMenu.style.display = "block";
  contextMenu.querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", () => {
      const index = Number(button.dataset.contextIndex ?? "0");
      const selected = items[index];
      hideContextMenu();
      selected?.action();
    });
  });
}

function hideContextMenu() {
  if (!contextMenu) return;
  contextMenu.style.display = "none";
  contextMenu.innerHTML = "";
}
