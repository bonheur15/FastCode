import { GRID_SIZE } from "./store.js";

export async function fetchJson(path, options) {
  const res = await fetch(path, options);
  if (!res.ok) throw new Error(`Failed to fetch ${path}`);
  return res.json();
}

export function getSchemaLabel(schema) {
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

export function parseFieldValue(value, type) {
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

export function snapValue(value) {
  return Math.round(value / GRID_SIZE) * GRID_SIZE;
}

export function formatJson(value) {
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}
