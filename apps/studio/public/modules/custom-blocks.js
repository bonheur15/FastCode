import { fetchJson } from "./utils.js";

export function initCustomBlocks(dom, state, refreshBlocks) {
  async function createCustomBlock() {
    const name = prompt("Custom block name (camelCase)");
    if (!name) return;
    const displayName = prompt("Display name", name);
    if (!displayName) return;
    const payload = { id: name.trim(), displayName: displayName.trim() };
    await fetchJson("/api/blocks/custom", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    await refreshBlocks();
  }

  dom.createBlockButton?.addEventListener("click", () => {
    createCustomBlock().catch((error) => alert(error.message));
  });
}
