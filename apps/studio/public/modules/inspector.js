import { parseFieldValue, formatJson } from "./utils.js";

export function renderConfigForm(node, block, dom, state, history) {
  if (!dom.configPanel) return;
  if (!block?.configSchema?.properties) {
    dom.configPanel.innerHTML = `
      <div class="card-title">Configuration</div>
      <div class="card-meta">No configurable fields for this block.</div>
    `;
    return;
  }
  const fields = Object.entries(block.configSchema.properties)
    .map(([key, schema]) => renderField(node, key, schema))
    .join("");
  dom.configPanel.innerHTML = `
    <div class="card-title">Configuration</div>
    ${fields || `<div class="card-meta">No configurable fields for this block.</div>`}
  `;
  dom.configPanel.querySelectorAll("[data-config-key]").forEach((input) => {
    input.addEventListener("change", (event) => {
      const target = event.target;
      if (!target) return;
      const key = target.dataset.configKey;
      const type = target.dataset.configType;
      const value = parseFieldValue(target.value, type);
      node.config = { ...(node.config ?? {}), [key]: value };
      history.setDirty(true);
      history.pushHistory();
    });
  });
  dom.configPanel.querySelectorAll(".format-json").forEach((button) => {
    button.addEventListener("click", () => {
      const key = button.dataset.configKey;
      const textarea = dom.configPanel.querySelector(`[data-config-key="${key}"]`);
      if (!textarea) return;
      textarea.value = formatJson(textarea.value);
      textarea.dispatchEvent(new Event("change", { bubbles: true }));
    });
  });
}

export function resetConfigPanel(dom) {
  if (!dom.configPanel) return;
  dom.configPanel.innerHTML = `
    <div class="card-title">Configuration</div>
    <div class="card-meta">Select a node to edit settings.</div>
  `;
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
        <textarea class="code-area" rows="10" data-config-key="${key}" data-config-type="object">${value ? JSON.stringify(value, null, 2) : "{}"}</textarea>
        <button class="ghost format-json" data-config-key="${key}">Format JSON</button>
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
