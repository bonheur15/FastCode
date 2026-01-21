import { dom } from "./modules/dom.js";
import { state, view } from "./modules/store.js";
import { fetchJson, getSchemaLabel, snapValue, formatJson } from "./modules/utils.js";
import { renderConfigForm, resetConfigPanel } from "./modules/inspector.js";
import { createHistory } from "./modules/history.js";
import { createCanvas } from "./modules/canvas.js";
import { initBlockLibrary } from "./modules/block-library.js";
import { initCustomBlocks } from "./modules/custom-blocks.js";

const history = {};
const resolveBlock = (blockRef) => {
  if (!blockRef) return null;
  const id = blockRef.includes("/") ? blockRef.split("/")[1].split("@")[0] : blockRef;
  return state.blocks.find((block) => block.id === id) ?? null;
};

const canvas = createCanvas(state, view, dom, history, renderConfigForm, resetConfigPanel, resolveBlock);
Object.assign(history, createHistory(state, dom, () => canvas.renderCanvas(), renderConfigForm, resetConfigPanel, resolveBlock));

const blockLibrary = initBlockLibrary(state, dom, canvas, history, getSchemaLabel, snapValue);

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

    dom.projectCard.innerHTML = `
      <div class="card-title">${project.name}</div>
      <div class="card-meta">${project.id} · v${project.version}</div>
    `;

    dom.flowCount.textContent = flows.length;
    dom.blockCount.textContent = blocks.length;
    dom.runtimeMode.textContent = project.runtime?.mode ?? "—";

    renderFlowList();
    blockLibrary.renderBlockLibrary();

    setStatus("Online");
    startStatusHeartbeat();
  } catch (error) {
    setStatus("Offline");
    dom.projectCard.innerHTML = `<div class="card-title">No connection</div><div class="card-meta">${error.message}</div>`;
    startStatusHeartbeat();
  }
}

function setStatus(label) {
  dom.statusEl.textContent = label;
  if (dom.statusPill) dom.statusPill.textContent = label;
}

function startStatusHeartbeat() {
  if (state.statusInterval) return;
  state.statusInterval = setInterval(async () => {
    try {
      await fetch("/api/project", { cache: "no-store" });
      setStatus("Online");
    } catch {
      setStatus("Offline");
    }
  }, 3000);
}

function renderFlowList() {
  dom.flowList.innerHTML = state.flows
    .map(
      (flow) => `
        <div class="list-item" data-id="${flow.id}">
          <strong>${flow.name}</strong>
          <small>${flow.id}</small>
        </div>
      `
    )
    .join("");

  dom.flowList.querySelectorAll(".list-item").forEach((item) => {
    item.addEventListener("click", async () => {
      dom.flowList.querySelectorAll(".list-item").forEach((node) => node.classList.remove("active"));
      item.classList.add("active");
      await loadFlow(item.dataset.id);
    });
  });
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
  canvas.loadLayout(flow);
  canvas.renderCanvas();
  history.setDirty(false);
  dom.flowDetails.innerHTML = `
    <div class="card-title">${flow.name}</div>
    <div class="card-meta">${flow.nodes.length} nodes · ${flow.edges.length} edges</div>
  `;
  resetConfigPanel(dom);
  history.resetHistory();
}

function bindEvents() {
  canvas.initCanvasInteractions();

  dom.blockSearch?.addEventListener("input", () => {
    blockLibrary.filterBlocks();
  });

  dom.canvasEl.addEventListener("drop", (event) => {
    event.preventDefault();
    const blockId = event.dataTransfer?.getData("text/plain");
    if (!blockId || !state.selectedFlow) return;
    const rect = dom.canvasEl.getBoundingClientRect();
    const x = (event.clientX - rect.left - view.x) / view.scale;
    const y = (event.clientY - rect.top - view.y) / view.scale;
    blockLibrary.addBlockToCanvas(blockId, { x: snapValue(x), y: snapValue(y) });
  });
  dom.canvasEl.addEventListener("dragover", (event) => {
    event.preventDefault();
  });

  dom.runButton.addEventListener("click", async () => {
    if (!state.selectedFlow) {
      dom.flowOutput.textContent = "Select a flow to run.";
      return;
    }
    try {
      const input = JSON.parse(dom.flowInput.value || "{}");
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
      dom.flowOutput.textContent = JSON.stringify(data.outputs ?? data, null, 2);
      if (Array.isArray(data.traces)) {
        dom.tracePanel.innerHTML = data.traces
          .map(
            (trace) => `
              <div class="list-item">
                <strong>${trace.blockRef}</strong>
                <small>${trace.status} · ${Math.max(0, (trace.endedAt ?? trace.startedAt) - trace.startedAt)}ms</small>
                ${trace.outputPreview?.attempts ? `<small>attempts: ${trace.outputPreview.attempts}</small>` : ""}
                ${trace.outputPreview?.state ? `<small>state: ${trace.outputPreview.state}</small>` : ""}
              </div>
            `
          )
          .join("");
      }
    } catch (error) {
      dom.flowOutput.textContent = error.message;
    }
  });

  dom.formatInputButton.addEventListener("click", () => {
    dom.flowInput.value = formatJson(dom.flowInput.value);
  });

  dom.saveFlowButton.addEventListener("click", async () => {
    if (!state.selectedFlow) return;
    const payload = history.serializeFlow();
    try {
      await fetch(`/api/flows/${state.selectedFlow.id}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      history.setDirty(false);
    } catch (_error) {
      dom.saveStatus.textContent = "Save failed";
      dom.saveStatus.classList.add("unsaved");
    }
  });

  dom.undoButton?.addEventListener("click", () => {
    if (history.history.past.length <= 1) return;
    const current = history.history.past.pop();
    if (current) history.history.future.unshift(current);
    const previous = history.history.past[history.history.past.length - 1];
    if (previous) history.restoreState(previous);
  });

  dom.redoButton?.addEventListener("click", () => {
    if (!history.history.future.length) return;
    const next = history.history.future.shift();
    if (!next) return;
    history.history.past.push(next);
    history.restoreState(next);
  });

  dom.duplicateButton?.addEventListener("click", () => {
    canvas.duplicateSelection();
  });

  dom.deleteButton?.addEventListener("click", () => {
    canvas.deleteSelection();
  });

  dom.toggleLeftButton.addEventListener("click", () => {
    dom.sidebarEl.classList.toggle("hidden");
    dom.workspaceEl.classList.toggle("hide-left");
  });

  dom.toggleRightButton.addEventListener("click", () => {
    dom.inspectorEl.classList.toggle("hidden");
    dom.workspaceEl.classList.toggle("hide-right");
  });

  dom.dockTrigger?.addEventListener("click", () => {
    dom.dockPopover?.classList.toggle("open");
  });
  document.addEventListener("click", (event) => {
    if (!dom.dockPopover || !dom.dockTrigger) return;
    const isInside = dom.dockPopover.contains(event.target) || dom.dockTrigger.contains(event.target);
    if (!isInside) {
      dom.dockPopover.classList.remove("open");
    }
  });

  window.addEventListener("keydown", (event) => {
    if (event.target && ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName)) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "d") {
      event.preventDefault();
      canvas.duplicateSelection();
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      canvas.deleteSelection();
    }
  });
}

bindEvents();
initCustomBlocks(dom, state, refreshBlocks);
loadStudio();
canvas.updateView();

async function refreshBlocks() {
  const blocks = await fetchJson("/api/blocks");
  state.blocks = blocks;
  state.filteredBlocks = blocks;
  dom.blockCount.textContent = blocks.length;
  blockLibrary.renderBlockLibrary();
}
