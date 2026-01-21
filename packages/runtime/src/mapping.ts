type MappingValue = string | { const: unknown } | { template: string };

function readPath(source: unknown, path: string): unknown {
  if (!path.startsWith("$.")) return undefined;
  const tokens = path.slice(2).split(".");
  let current: unknown = source;
  for (const token of tokens) {
    if (current === null || current === undefined) return undefined;
    if (typeof current !== "object") return undefined;
    const record = current as Record<string, unknown>;
    current = record[token];
  }
  return current;
}

function applyTemplate(template: string, source: unknown): string {
  return template.replace(/\$\{([^}]+)\}/g, (_match, expr) => {
    const trimmed = String(expr).trim();
    const value = readPath(source, trimmed.startsWith("$.") ? trimmed : `$.${trimmed}`);
    return value === undefined || value === null ? "" : String(value);
  });
}

export function applyMapping(
  source: Record<string, unknown>,
  mapping?: Record<string, MappingValue>
): Record<string, unknown> {
  if (!mapping) return source;
  const result: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(mapping)) {
    if (typeof spec === "string") {
      result[key] = spec.includes("${") ? applyTemplate(spec, source) : readPath(source, spec);
      continue;
    }
    if ("const" in spec) {
      result[key] = spec.const;
      continue;
    }
    if ("template" in spec) {
      result[key] = applyTemplate(spec.template, source);
      continue;
    }
    result[key] = undefined;
  }
  return result;
}
