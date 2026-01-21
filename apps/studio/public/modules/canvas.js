import { getSchemaLabel, snapValue } from "./utils.js";

export function createCanvas(state, view, dom, history, renderConfigForm, resetConfigPanel, resolveBlock) {
  let connectState = null;
  let dragState = null;
  let selectionState = null;
  let panState = null;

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
    dom.nodesEl.innerHTML = "";
    dom.edgesEl.innerHTML = "";
    for (const node of state.nodes) {
      const position = state.positions.get(node.id) ?? { x: 80, y: 80 };
      const block = resolveBlock(node.blockRef);
      const nodeEl = document.createElement("div");
      const selected = state.selectedNodeIds.has(node.id);
      nodeEl.className = `node${selected ? " selected" : ""}`;
      nodeEl.style.left = `${position.x}px`;
      nodeEl.style.top = `${position.y}px`;
      nodeEl.dataset.node = node.id;
      const badges = [];
      if (block?.id === "control.loop") badges.push("loop");
      if (block?.id === "data.map") badges.push("map");
      const badgeHtml = badges.length ? badges.map((b) => `<span class=\"node-badge\">${b}</span>`).join("") : "";
      nodeEl.innerHTML = `
        <div class="node-header">
          <div class="node-title">${block?.displayName ?? node.blockRef}</div>
          <div class="node-kind">${node.kind}</div>
        </div>
        <div class="node-badges">${badgeHtml}</div>
        <div class="ports">
          ${renderPorts(block?.inputPorts ?? {}, "input")}
          ${renderPorts(block?.outputPorts ?? {}, "output")}
        </div>
        <code>${node.blockRef}</code>
      `;
      nodeEl.addEventListener("mousedown", (event) => startDrag(event, node.id));
      nodeEl.addEventListener("click", (event) => setSelection(node.id, event));
      dom.nodesEl.appendChild(nodeEl);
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

  function drawEdges(preview) {
    dom.edgesEl.innerHTML = "";
    const canvasRect = dom.canvasEl.getBoundingClientRect();
    for (const edge of state.edges) {
      const from = findPortPosition(edge.from.node, edge.from.port, "output", canvasRect);
      const to = findPortPosition(edge.to.node, edge.to.port, "input", canvasRect);
      if (!from || !to) continue;
      const path = renderEdgePath(from, to, false, null, edge.id === state.selectedEdgeId);
      path.dataset.edge = edge.id;
      path.classList.add("edge-path");
      path.addEventListener("mouseenter", () => {
        path.classList.add("hovered");
      });
      path.addEventListener("mouseleave", () => {
        path.classList.remove("hovered");
      });
      path.addEventListener("click", (event) => {
        event.stopPropagation();
        state.selectedEdgeId = edge.id;
        state.selectedNodeIds.clear();
        state.selectedNodeId = null;
        renderCanvas();
      });
      dom.edgesEl.appendChild(path);
    }
    if (preview) {
      dom.edgesEl.appendChild(renderEdgePath(preview.from, preview.to, true, preview.color));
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
    const nodeEl = dom.nodesEl.querySelector(`[data-node="${nodeId}"]`);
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
    const dx = (event.clientX - dragState.startX) / view.scale;
    const dy = (event.clientY - dragState.startY) / view.scale;
    for (const entry of dragState.origins) {
      if (!entry.pos) continue;
      state.positions.set(entry.id, {
        x: snapValue(entry.pos.x + dx),
        y: snapValue(entry.pos.y + dy)
      });
    }
    history.setDirty(true);
    renderCanvas();
  }

  function stopDrag() {
    if (dragState) {
      history.pushHistory();
    }
    dragState = null;
    document.removeEventListener("mousemove", onDrag);
    document.removeEventListener("mouseup", stopDrag);
  }

  function startConnect(event, nodeId, port, kind) {
    if (kind !== "output") return;
    event.stopPropagation();
    const canvasRect = dom.canvasEl.getBoundingClientRect();
    const from = findPortPosition(nodeId, port, "output", canvasRect);
    connectState = { nodeId, port, from };
    document.addEventListener("mousemove", onConnectMove);
    document.addEventListener("mouseup", onConnectEnd);
  }

  function onConnectMove(event) {
    if (!connectState) return;
    const canvasRect = dom.canvasEl.getBoundingClientRect();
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
        history.setDirty(true);
        history.pushHistory();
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
    const info = block?.id === "control.loop"
      ? "Loop: iterates items through the action target."
      : block?.id === "data.map"
        ? "Map: applies mapping per item and returns new array."
        : null;
    dom.flowDetails.innerHTML = `
      <div class="card-title">${block?.displayName ?? node.blockRef}</div>
      <div class="card-meta">${node.kind} · ${node.id}</div>
      ${info ? `<div class="card-meta">${info}</div>` : ""}
    `;
    renderConfigForm(node, block, dom, state, history);
    renderCanvas();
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
    dom.nodesEl.querySelectorAll(".port.invalid").forEach((el) => el.classList.remove("invalid"));
  }

  function setPortHighlight(nodeId, port, invalid) {
    if (!nodeId) return;
    const portEl = dom.nodesEl.querySelector(`[data-node="${nodeId}"] [data-port="${port}"]`);
    if (!portEl) return;
    portEl.classList.toggle("invalid", invalid);
  }

  function updateView() {
    dom.nodesEl.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
    dom.edgesEl.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
    if (dom.zoomLevel) {
      dom.zoomLevel.textContent = `${Math.round(view.scale * 100)}%`;
    }
  }

  function startSelectionBox(event) {
    const canvasRect = dom.canvasEl.getBoundingClientRect();
    const startX = event.clientX - canvasRect.left;
    const startY = event.clientY - canvasRect.top;
    selectionState = { startX, startY };
    dom.selectionRect.style.display = "block";
    dom.selectionRect.style.left = `${startX}px`;
    dom.selectionRect.style.top = `${startY}px`;
    dom.selectionRect.style.width = "0px";
    dom.selectionRect.style.height = "0px";
    document.addEventListener("mousemove", onSelectionMove);
    document.addEventListener("mouseup", endSelectionBox);
  }

  function onSelectionMove(event) {
    if (!selectionState) return;
    const canvasRect = dom.canvasEl.getBoundingClientRect();
    const currentX = event.clientX - canvasRect.left;
    const currentY = event.clientY - canvasRect.top;
    const left = Math.min(selectionState.startX, currentX);
    const top = Math.min(selectionState.startY, currentY);
    const width = Math.abs(currentX - selectionState.startX);
    const height = Math.abs(currentY - selectionState.startY);
    dom.selectionRect.style.left = `${left}px`;
    dom.selectionRect.style.top = `${top}px`;
    dom.selectionRect.style.width = `${width}px`;
    dom.selectionRect.style.height = `${height}px`;
  }

  function endSelectionBox(event) {
    if (!selectionState) return;
    const canvasRect = dom.canvasEl.getBoundingClientRect();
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
    dom.selectionRect.style.display = "none";
    dom.selectionRect.style.width = "0px";
    dom.selectionRect.style.height = "0px";
    selectionState = null;
    document.removeEventListener("mousemove", onSelectionMove);
    document.removeEventListener("mouseup", endSelectionBox);
    renderCanvas();
  }

  function getNodeWorldBounds(nodeId, canvasRect) {
    const nodeEl = dom.nodesEl.querySelector(`[data-node="${nodeId}"]`);
    if (!nodeEl) return null;
    const rect = nodeEl.getBoundingClientRect();
    return {
      left: rect.left - canvasRect.left,
      top: rect.top - canvasRect.top,
      right: rect.right - canvasRect.left,
      bottom: rect.bottom - canvasRect.top
    };
  }

  function zoomToFit() {
    if (!state.nodes.length) return;
    const canvasRect = dom.canvasEl.getBoundingClientRect();
    let bounds = null;
    for (const node of state.nodes) {
      const nodeEl = dom.nodesEl.querySelector(`[data-node="${node.id}"]`);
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
    if (!dom.minimapEl) return;
    dom.minimapEl.innerHTML = "";
    const width = dom.minimapEl.clientWidth || 180;
    const height = dom.minimapEl.clientHeight || 120;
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
      dom.minimapEl.appendChild(rect);
    }

    const canvasRect = dom.canvasEl.getBoundingClientRect();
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
    dom.minimapEl.appendChild(viewport);
  }

  function getCanvasCenter() {
    const rect = dom.canvasEl.getBoundingClientRect();
    return {
      x: (rect.width / 2 - view.x) / view.scale,
      y: (rect.height / 2 - view.y) / view.scale
    };
  }

  function deleteSelection() {
    if (state.selectedEdgeId) {
      state.edges = state.edges.filter((edge) => edge.id !== state.selectedEdgeId);
      state.selectedEdgeId = null;
      history.setDirty(true);
      history.pushHistory();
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
    history.setDirty(true);
    history.pushHistory();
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
    history.setDirty(true);
    history.pushHistory();
    renderCanvas();
  }

  function focusNode(nodeId) {
    const pos = state.positions.get(nodeId);
    if (!pos) return;
    const canvasRect = dom.canvasEl.getBoundingClientRect();
    view.x = canvasRect.width / 2 - pos.x * view.scale;
    view.y = canvasRect.height / 2 - pos.y * view.scale;
    updateView();
    drawEdges();
  }

  function showContextMenu(x, y, items) {
    if (!dom.contextMenu) return;
    dom.contextMenu.innerHTML = items
      .map(
        (item, idx) =>
          `<button data-context-index="${idx}" type="button">${item.label}</button>`
      )
      .join("");
    const rect = dom.canvasEl.getBoundingClientRect();
    dom.contextMenu.style.left = `${x - rect.left}px`;
    dom.contextMenu.style.top = `${y - rect.top}px`;
    dom.contextMenu.style.display = "block";
    dom.contextMenu.querySelectorAll("button").forEach((button) => {
      button.addEventListener("click", () => {
        const index = Number(button.dataset.contextIndex ?? "0");
        const selected = items[index];
        hideContextMenu();
        selected?.action();
      });
    });
  }

  function hideContextMenu() {
    if (!dom.contextMenu) return;
    dom.contextMenu.style.display = "none";
    dom.contextMenu.innerHTML = "";
  }

  function initCanvasInteractions() {
    dom.canvasEl.addEventListener("mousedown", (event) => {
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

    dom.canvasEl.addEventListener("dragover", (event) => {
      event.preventDefault();
    });

    dom.canvasEl.addEventListener("contextmenu", (event) => {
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

    dom.zoomInButton?.addEventListener("click", () => {
      view.scale = Math.min(1.6, view.scale + 0.1);
      updateView();
      drawEdges();
      renderMinimap();
    });

    dom.zoomOutButton?.addEventListener("click", () => {
      view.scale = Math.max(0.6, view.scale - 0.1);
      updateView();
      drawEdges();
      renderMinimap();
    });

    dom.fitViewButton?.addEventListener("click", () => {
      zoomToFit();
    });

    dom.autoLayoutButton?.addEventListener("click", () => {
      layoutNodes();
      renderCanvas();
      history.setDirty(true);
      history.pushHistory();
    });

    document.addEventListener("mousemove", (event) => {
      if (!panState) return;
      view.x = panState.originX + (event.clientX - panState.startX);
      view.y = panState.originY + (event.clientY - panState.startY);
      updateView();
      drawEdges();
      renderMinimap();
    });

    document.addEventListener("mouseup", () => {
      panState = null;
    });
  }

  function onPan(event) {
    if (!panState) return;
    view.x = panState.originX + (event.clientX - panState.startX);
    view.y = panState.originY + (event.clientY - panState.startY);
    updateView();
    drawEdges();
  }

  function stopPan() {
    panState = null;
    document.removeEventListener("mousemove", onPan);
    document.removeEventListener("mouseup", stopPan);
  }

  return {
    loadLayout,
    layoutNodes,
    renderCanvas,
    renderMinimap,
    getCanvasCenter,
    setSelection,
    deleteSelection,
    duplicateSelection,
    focusNode,
    zoomToFit,
    updateView,
    initCanvasInteractions
  };
}
