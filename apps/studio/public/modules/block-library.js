export function initBlockLibrary(state, dom, canvas, history, getSchemaLabel, snapValue) {
  function renderBlockLibrary() {
    const grouped = groupBlocks(state.filteredBlocks);
    dom.blockList.innerHTML = Object.entries(grouped)
      .map(([category, blocks]) => renderCategory(category, blocks))
      .join("");

    dom.blockList.querySelectorAll(".category-header").forEach((header) => {
      header.addEventListener("click", () => {
        const section = header.closest(".category");
        section?.classList.toggle("collapsed");
      });
    });

    dom.blockList.querySelectorAll(".list-item").forEach((item) => {
      item.addEventListener("dragstart", (event) => {
        event.dataTransfer?.setData("text/plain", item.dataset.block ?? "");
      });
      item.addEventListener("mouseenter", () => showBlockTooltip(item.dataset.block));
      item.addEventListener("mouseleave", () => hideBlockTooltip());
      item.addEventListener("dblclick", () => addBlockToCanvas(item.dataset.block));
    });
  }

  function filterBlocks() {
    const query = (dom.blockSearch?.value ?? "").toLowerCase();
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
      <div class="category collapsed">
        <div class="category-header">
          <span>${category}</span>
          <span>${blocks.length}</span>
        </div>
        <div class="category-body">${entries}</div>
      </div>
    `;
  }

  function showBlockTooltip(blockId) {
    if (!dom.blockTooltip) return;
    const block = state.blocks.find((entry) => entry.id === blockId);
    if (!block) return;
    dom.blockTooltip.innerHTML = `
      <h4>Inputs</h4>
      <div class="schema">${renderSchemaList(block.inputPorts)}</div>
      <h4>Outputs</h4>
      <div class="schema">${renderSchemaList(block.outputPorts)}</div>
    `;
    dom.blockTooltip.style.display = "block";
    document.addEventListener("mousemove", moveTooltip);
  }

  function hideBlockTooltip() {
    if (!dom.blockTooltip) return;
    dom.blockTooltip.style.display = "none";
    document.removeEventListener("mousemove", moveTooltip);
  }

  function moveTooltip(event) {
    if (!dom.blockTooltip) return;
    dom.blockTooltip.style.left = `${event.clientX + 12}px`;
    dom.blockTooltip.style.top = `${event.clientY + 12}px`;
  }

  function renderSchemaList(ports) {
    if (!ports || !Object.keys(ports).length) return "<div>none</div>";
    return Object.entries(ports)
      .map(([name, schema]) => `<div>${name}: ${getSchemaLabel(schema)}</div>`)
      .join("");
  }

  function addBlockToCanvas(blockId, position) {
    const block = state.blocks.find((entry) => entry.id === blockId);
    if (!block || !state.selectedFlow) return;
    const newNode = {
      id: `node_${Date.now()}`,
      kind: block.kind,
      blockRef: `fastcode/${block.id}@${block.version}`,
      config: {}
    };
    state.nodes.push(newNode);
    const point = position ?? canvas.getCanvasCenter();
    state.positions.set(newNode.id, { x: snapValue(point.x), y: snapValue(point.y) });
    canvas.renderCanvas();
    canvas.setSelection(newNode.id);
    history.setDirty(true);
    history.pushHistory();
  }

  return { renderBlockLibrary, filterBlocks, addBlockToCanvas };
}
