const statusEl = document.getElementById("status");
const projectCard = document.getElementById("project-card");
const flowList = document.getElementById("flow-list");
const blockList = document.getElementById("block-list");
const flowDetails = document.getElementById("flow-details");
const flowInput = document.getElementById("flow-input");
const flowOutput = document.getElementById("flow-output");
const runButton = document.getElementById("run-flow");

const flowCount = document.getElementById("flow-count");
const blockCount = document.getElementById("block-count");
const runtimeMode = document.getElementById("runtime-mode");

let selectedFlow = null;

async function fetchJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`Failed to fetch ${path}`);
  return res.json();
}

async function loadStudio() {
  try {
    statusEl.textContent = "Syncing…";
    const [project, flows, blocks] = await Promise.all([
      fetchJson("/api/project"),
      fetchJson("/api/flows"),
      fetchJson("/api/blocks")
    ]);

    projectCard.innerHTML = `
      <div class="card-title">${project.name}</div>
      <div class="card-meta">${project.id} · v${project.version}</div>
    `;

    flowCount.textContent = flows.length;
    blockCount.textContent = blocks.length;
    runtimeMode.textContent = project.runtime?.mode ?? "—";

    flowList.innerHTML = flows
      .map(
        (flow) => `
          <div class="list-item" data-id="${flow.id}">
            <strong>${flow.name}</strong>
            <small>${flow.id}</small>
          </div>
        `
      )
      .join("");

    blockList.innerHTML = blocks
      .map(
        (block) => `
          <div class="list-item">
            <strong>${block.displayName}</strong>
            <small>${block.id} · ${block.kind}</small>
          </div>
        `
      )
      .join("");

    flowList.querySelectorAll(".list-item").forEach((item) => {
      item.addEventListener("click", async () => {
        flowList.querySelectorAll(".list-item").forEach((node) => node.classList.remove("active"));
        item.classList.add("active");
        const id = item.dataset.id;
        selectedFlow = await fetchJson(`/api/flows/${id}`);
        flowDetails.innerHTML = `
          <div class="card-title">${selectedFlow.name}</div>
          <div class="card-meta">${selectedFlow.nodes.length} nodes · ${selectedFlow.edges.length} edges</div>
        `;
      });
    });

    statusEl.textContent = "Online";
  } catch (error) {
    statusEl.textContent = "Offline";
    projectCard.innerHTML = `<div class="card-title">No connection</div><div class="card-meta">${error.message}</div>`;
  }
}

runButton.addEventListener("click", async () => {
  if (!selectedFlow) {
    flowOutput.textContent = "Select a flow to run.";
    return;
  }
  try {
    const input = JSON.parse(flowInput.value || "{}");
    const res = await fetch(`/api/flows/${selectedFlow.id}/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ input })
    });
    const data = await res.json();
    flowOutput.textContent = JSON.stringify(data, null, 2);
  } catch (error) {
    flowOutput.textContent = error.message;
  }
});

loadStudio();
