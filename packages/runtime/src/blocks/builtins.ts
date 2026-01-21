import Ajv from "ajv";
import type { RegisteredBlock } from "../types";
import { applyMapping } from "../mapping";
import { coreSchemaIds } from "@fastcode/schema";

const ajv = new Ajv({ allErrors: true, strict: false });

const anyObjectSchema = {
  type: "object",
  additionalProperties: true
};

const anyValueSchema = {
  type: ["object", "array", "string", "number", "boolean", "null"],
  additionalProperties: true
};
const rateLimitBuckets = new Map<string, { tokens: number; lastRefill: number }>();
const circuitStates = new Map<string, { failures: number; state: "closed" | "open" | "half-open"; openedAt?: number }>();

function resolveKey(input: Record<string, unknown>, config?: Record<string, unknown>) {
  return String(input.key ?? config?.key ?? "default");
}

const httpRoute: RegisteredBlock = {
  id: "http.route",
  displayName: "HTTP Route",
  version: "1.0.0",
  kind: "input",
  purity: "effectful",
  category: "HTTP",
  inputPorts: {
    ctx: { $ref: coreSchemaIds.ctx }
  },
  outputPorts: {
    params: anyObjectSchema,
    query: anyObjectSchema,
    body: anyObjectSchema,
    headers: anyObjectSchema,
    ctx: { $ref: coreSchemaIds.ctx }
  },
  configSchema: {
    type: "object",
    properties: {
      method: { type: "string" },
      path: { type: "string" }
    },
    required: ["method", "path"]
  },
  run: async ({ input, ctx }) => {
    return {
      params: input.params ?? {},
      query: input.query ?? {},
      body: input.body ?? {},
      headers: input.headers ?? {},
      ctx
    };
  }
};

const httpResponse: RegisteredBlock = {
  id: "http.response",
  displayName: "HTTP Response",
  version: "1.0.0",
  kind: "output",
  purity: "effectful",
  category: "HTTP",
  inputPorts: {
    body: { type: ["object", "array", "string", "number", "boolean", "null"], additionalProperties: true },
    status: { type: "number" },
    headers: { type: "object", additionalProperties: { type: "string" } }
  },
  outputPorts: {
    response: {
      type: "object",
      properties: {
        status: { type: "number" },
        body: { type: ["object", "array", "string", "number", "boolean", "null"], additionalProperties: true },
        headers: { type: "object", additionalProperties: { type: "string" } }
      },
      required: ["status", "body"]
    }
  },
  configSchema: {
    type: "object",
    properties: {
      status: { type: "number", default: 200 }
    }
  },
  run: async ({ input, config }) => {
    const status = Number(config?.status ?? input.status ?? 200);
    return {
      response: {
        status,
        body: input.body ?? null,
        headers: input.headers ?? {}
      }
    };
  }
};

const dataTransform: RegisteredBlock = {
  id: "data.transform",
  displayName: "Transform",
  version: "1.0.0",
  kind: "process",
  purity: "pure",
  category: "Data",
  inputPorts: {
    input: anyObjectSchema
  },
  outputPorts: {
    output: anyObjectSchema
  },
  configSchema: {
    type: "object",
    properties: {
      mapping: { type: "object", additionalProperties: true }
    }
  },
  run: async ({ input, config, ctx }) => {
    const mapping = (config?.mapping ?? {}) as Record<string, unknown>;
    const normalized: Record<string, { const: unknown } | string | { template: string }> = {};
    for (const [key, value] of Object.entries(mapping)) {
      if (typeof value === "string") {
        normalized[key] = value;
        continue;
      }
      if (value && typeof value === "object" && "const" in value) {
        normalized[key] = { const: (value as { const: unknown }).const };
        continue;
      }
      normalized[key] = { const: value };
    }
    const source = (input.input && typeof input.input === "object") ? (input.input as Record<string, unknown>) : input;
    const output = applyMapping(source, normalized);
    for (const [key, value] of Object.entries(output)) {
      if (value === "NOW") {
        output[key] = new Date(ctx.now?.() ?? Date.now()).toISOString();
      }
    }
    return { output };
  }
};

const dataValidate: RegisteredBlock = {
  id: "data.validate",
  displayName: "Validate",
  version: "1.0.0",
  kind: "process",
  purity: "pure",
  category: "Data",
  inputPorts: {
    input: anyObjectSchema
  },
  outputPorts: {
    output: anyObjectSchema
  },
  configSchema: {
    type: "object",
    properties: {
      schema: { type: "object" }
    },
    required: ["schema"]
  },
  run: async ({ input, config }) => {
    const schema = config?.schema as Record<string, unknown> | undefined;
    if (!schema) throw new Error("Validation schema missing");
    const validate = ajv.compile(schema);
    const valid = validate(input.input);
    if (!valid) {
      const detail = (validate.errors ?? []).map((err) => `${err.instancePath} ${err.message ?? "invalid"}`).join("; ");
      throw new Error(`Validation failed: ${detail}`);
    }
    return { output: input.input };
  }
};

const logicIf: RegisteredBlock = {
  id: "logic.if",
  displayName: "If",
  version: "1.0.0",
  kind: "control",
  purity: "pure",
  category: "Logic",
  inputPorts: {
    condition: { type: "boolean" },
    value: anyObjectSchema
  },
  outputPorts: {
    then: anyObjectSchema,
    else: anyObjectSchema
  },
  run: async ({ input }) => {
    return input.condition ? { then: input.value } : { else: input.value };
  }
};

const logicSwitch: RegisteredBlock = {
  id: "logic.switch",
  displayName: "Switch",
  version: "1.0.0",
  kind: "control",
  purity: "pure",
  category: "Logic",
  inputPorts: {
    value: { type: ["string", "number", "boolean", "null"] }
  },
  outputPorts: {
    case_0: anyObjectSchema,
    case_1: anyObjectSchema,
    case_2: anyObjectSchema,
    default: anyObjectSchema
  },
  configSchema: {
    type: "object",
    properties: {
      cases: { type: "array", items: { type: ["string", "number", "boolean", "null"] } }
    }
  },
  run: async ({ input, config }) => {
    const cases = Array.isArray(config?.cases) ? (config?.cases as Array<string | number | boolean | null>) : [];
    const idx = cases.findIndex((entry) => entry === input.value);
    if (idx === 0) return { case_0: { value: input.value } };
    if (idx === 1) return { case_1: { value: input.value } };
    if (idx === 2) return { case_2: { value: input.value } };
    return { default: { value: input.value } };
  }
};

const errorCatch: RegisteredBlock = {
  id: "error.tryCatch",
  displayName: "Try/Catch",
  version: "1.0.0",
  kind: "control",
  purity: "pure",
  category: "Errors",
  inputPorts: {
    input: anyObjectSchema,
    error: anyObjectSchema
  },
  outputPorts: {
    success: anyObjectSchema,
    failure: anyObjectSchema
  },
  run: async ({ input }) => {
    if (input.error && Object.keys(input.error as Record<string, unknown>).length) {
      return { failure: input.error };
    }
    return { success: input.input };
  }
};

const controlParallel: RegisteredBlock = {
  id: "control.parallel",
  displayName: "Parallel",
  version: "1.0.0",
  kind: "control",
  purity: "pure",
  category: "Control",
  inputPorts: {
    input: anyObjectSchema
  },
  outputPorts: {
    branch: anyObjectSchema
  },
  run: async ({ input }) => {
    return { branch: input.input };
  }
};

const controlJoin: RegisteredBlock = {
  id: "control.join",
  displayName: "Join",
  version: "1.0.0",
  kind: "control",
  purity: "pure",
  category: "Control",
  inputPorts: {
    left: anyObjectSchema,
    right: anyObjectSchema
  },
  outputPorts: {
    output: anyObjectSchema
  },
  run: async ({ input }) => {
    return { output: { left: input.left, right: input.right } };
  }
};

const controlRateLimit: RegisteredBlock = {
  id: "control.rateLimit",
  displayName: "Rate Limit",
  version: "1.0.0",
  kind: "control",
  purity: "effectful",
  category: "Control",
  inputPorts: {
    input: anyObjectSchema,
    key: { type: "string" },
    action: anyObjectSchema
  },
  outputPorts: {
    output: anyObjectSchema,
    remaining: { type: "number" }
  },
  configSchema: {
    type: "object",
    properties: {
      key: { type: "string" },
      max: { type: "number", default: 10 },
      intervalMs: { type: "number", default: 1000 }
    }
  },
  run: async ({ input, config }) => {
    const key = resolveKey(input, config);
    const max = Number(config?.max ?? 10);
    const intervalMs = Number(config?.intervalMs ?? 1000);
    const now = Date.now();
    const bucket = rateLimitBuckets.get(key) ?? { tokens: max, lastRefill: now };
    const elapsed = now - bucket.lastRefill;
    const refillTokens = Math.floor((elapsed / intervalMs) * max);
    if (refillTokens > 0) {
      bucket.tokens = Math.min(max, bucket.tokens + refillTokens);
      bucket.lastRefill = now;
    }
    if (bucket.tokens <= 0) {
      rateLimitBuckets.set(key, bucket);
      throw new Error(`Rate limit exceeded for ${key}`);
    }
    bucket.tokens -= 1;
    rateLimitBuckets.set(key, bucket);
    const action = input.action;
    if (typeof action === "function") {
      const payload = input.input ?? input.payload ?? input;
      const result = await action(payload);
      return { output: result, remaining: bucket.tokens };
    }
    return { output: input.input ?? input, remaining: bucket.tokens };
  }
};

const controlRetry: RegisteredBlock = {
  id: "control.retry",
  displayName: "Retry / Backoff",
  version: "1.0.0",
  kind: "control",
  purity: "effectful",
  category: "Control",
  inputPorts: {
    input: anyObjectSchema,
    action: anyObjectSchema
  },
  outputPorts: {
    output: anyObjectSchema,
    attempts: { type: "number" }
  },
  configSchema: {
    type: "object",
    properties: {
      retries: { type: "number", default: 3 },
      backoffMs: { type: "number", default: 200 },
      jitterMs: { type: "number", default: 100 }
    }
  },
  run: async ({ input, config }) => {
    const retries = Number(config?.retries ?? 3);
    const backoffMs = Number(config?.backoffMs ?? 200);
    const jitterMs = Number(config?.jitterMs ?? 100);
    const action = input.action;
    if (typeof action !== "function") {
      return { output: input.input ?? input, attempts: 0 };
    }
    const payload = input.input ?? input.payload ?? input;
    let attempt = 0;
    while (attempt <= retries) {
      try {
        const result = await action(payload);
        return { output: result, attempts: attempt + 1 };
      } catch (error) {
        if (attempt === retries) throw error;
        const delay = backoffMs * Math.pow(2, attempt) + Math.random() * jitterMs;
        await new Promise((resolve) => setTimeout(resolve, delay));
        attempt += 1;
      }
    }
    return { output: null, attempts: attempt };
  }
};

const controlCircuit: RegisteredBlock = {
  id: "control.circuit",
  displayName: "Circuit Breaker",
  version: "1.0.0",
  kind: "control",
  purity: "effectful",
  category: "Control",
  inputPorts: {
    input: anyObjectSchema,
    key: { type: "string" },
    action: anyObjectSchema
  },
  outputPorts: {
    output: anyObjectSchema,
    state: { type: "string" }
  },
  configSchema: {
    type: "object",
    properties: {
      key: { type: "string" },
      failureThreshold: { type: "number", default: 3 },
      resetTimeoutMs: { type: "number", default: 5000 }
    }
  },
  run: async ({ input, config }) => {
    const key = resolveKey(input, config);
    const threshold = Number(config?.failureThreshold ?? 3);
    const resetTimeoutMs = Number(config?.resetTimeoutMs ?? 5000);
    const now = Date.now();
    const circuit = circuitStates.get(key) ?? { failures: 0, state: "closed" };
    if (circuit.state === "open") {
      if (circuit.openedAt && now - circuit.openedAt > resetTimeoutMs) {
        circuit.state = "half-open";
      } else {
        circuitStates.set(key, circuit);
        throw new Error(`Circuit open for ${key}`);
      }
    }
    const action = input.action;
    if (typeof action !== "function") {
      return { output: input.input ?? input, state: circuit.state };
    }
    const payload = input.input ?? input.payload ?? input;
    try {
      const result = await action(payload);
      circuit.failures = 0;
      circuit.state = "closed";
      circuitStates.set(key, circuit);
      return { output: result, state: circuit.state };
    } catch (error) {
      circuit.failures += 1;
      if (circuit.failures >= threshold) {
        circuit.state = "open";
        circuit.openedAt = now;
      }
      circuitStates.set(key, circuit);
      throw error;
    }
  }
};

const dataMap: RegisteredBlock = {
  id: "data.map",
  displayName: "Map",
  version: "1.0.0",
  kind: "process",
  purity: "pure",
  category: "Data",
  inputPorts: {
    items: { type: "array" }
  },
  outputPorts: {
    items: { type: "array" },
    count: { type: "number" }
  },
  configSchema: {
    type: "object",
    properties: {
      mapping: { type: "object", additionalProperties: true }
    }
  },
  run: async ({ input, config }) => {
    const items = Array.isArray(input.items) ? input.items : [];
    const mapping = (config?.mapping ?? {}) as Record<string, unknown>;
    const normalized: Record<string, { const: unknown } | string | { template: string }> = {};
    for (const [key, value] of Object.entries(mapping)) {
      if (typeof value === "string") {
        normalized[key] = value;
        continue;
      }
      if (value && typeof value === "object" && "const" in value) {
        normalized[key] = { const: (value as { const: unknown }).const };
        continue;
      }
      normalized[key] = { const: value };
    }
    const mapped = items.map((item) => {
      const source = item && typeof item === "object" ? (item as Record<string, unknown>) : { value: item };
      return applyMapping(source, normalized);
    });
    return { items: mapped, count: mapped.length };
  }
};

const dataReduce: RegisteredBlock = {
  id: "data.reduce",
  displayName: "Reduce",
  version: "1.0.0",
  kind: "process",
  purity: "pure",
  category: "Data",
  inputPorts: {
    items: { type: "array" }
  },
  outputPorts: {
    result: anyObjectSchema
  },
  configSchema: {
    type: "object",
    properties: {
      mode: { type: "string", enum: ["sum", "count", "merge", "concat"] }
    }
  },
  run: async ({ input, config }) => {
    const items = Array.isArray(input.items) ? input.items : [];
    const mode = String(config?.mode ?? "count");
    if (mode === "sum") {
      const sum = items.reduce((acc, value) => acc + Number(value ?? 0), 0);
      return { result: sum };
    }
    if (mode === "merge") {
      const merged = items.reduce((acc, value) => ({ ...acc, ...(value as Record<string, unknown>) }), {});
      return { result: merged };
    }
    if (mode === "concat") {
      const merged = items.reduce((acc, value) => acc.concat(value ?? []), []);
      return { result: merged };
    }
    return { result: items.length };
  }
};

const dataLoop: RegisteredBlock = {
  id: "data.loop",
  displayName: "Loop",
  version: "1.0.0",
  kind: "process",
  purity: "pure",
  category: "Data",
  inputPorts: {
    items: { type: "array" }
  },
  outputPorts: {
    value: anyObjectSchema,
    count: { type: "number" }
  },
  run: async ({ input }) => {
    const items = Array.isArray(input.items) ? input.items : [];
    const last = items.length ? items[items.length - 1] : null;
    return { value: last ?? null, count: items.length };
  }
};

const controlLoop: RegisteredBlock = {
  id: "control.loop",
  displayName: "Loop / Map",
  version: "1.0.0",
  kind: "control",
  purity: "effectful",
  category: "Control",
  inputPorts: {
    items: { type: "array" },
    action: anyObjectSchema
  },
  outputPorts: {
    items: { type: "array" },
    count: { type: "number" }
  },
  run: async ({ input }) => {
    const items = Array.isArray(input.items) ? input.items : [];
    const action = input.action;
    if (typeof action !== "function") {
      return { items, count: items.length };
    }
    const results = [];
    for (const item of items) {
      results.push(await action(item));
    }
    return { items: results, count: results.length };
  }
};

const debugLog: RegisteredBlock = {
  id: "debug.log",
  displayName: "Console Log",
  version: "1.0.0",
  kind: "process",
  purity: "effectful",
  category: "Debug",
  inputPorts: {
    value: anyValueSchema
  },
  outputPorts: {
    value: anyValueSchema
  },
  configSchema: {
    type: "object",
    properties: {
      label: { type: "string" }
    }
  },
  run: async ({ input, ctx, config }) => {
    const label = config?.label ? String(config.label) : "log";
    ctx.logger?.info?.(`[${label}]`, { value: input.value });
    return { value: input.value };
  }
};

const debugConstant: RegisteredBlock = {
  id: "debug.constant",
  displayName: "Constant",
  version: "1.0.0",
  kind: "process",
  purity: "pure",
  category: "Debug",
  inputPorts: {},
  outputPorts: {
    value: anyValueSchema
  },
  configSchema: {
    type: "object",
    properties: {
      value: anyValueSchema
    }
  },
  run: async ({ config }) => {
    return { value: config?.value ?? 1 };
  }
};

const customFunction: RegisteredBlock = {
  id: "custom.function",
  displayName: "Custom Function",
  version: "1.0.0",
  kind: "process",
  purity: "effectful",
  category: "Custom",
  inputPorts: {
    input: anyValueSchema,
    ctx: { $ref: coreSchemaIds.ctx }
  },
  outputPorts: {
    output: anyValueSchema
  },
  configSchema: {
    type: "object",
    properties: {
      code: { type: "string" }
    },
    required: ["code"]
  },
  run: async ({ input, ctx, config }) => {
    const code = String(config?.code ?? "");
    if (!code) return { output: input.input };
    const fn = new Function("input", "ctx", "config", code);
    const result = await fn(input.input, ctx, config);
    return { output: result };
  }
};

export const builtInBlocks: Array<{ blockRef: string; block: RegisteredBlock }> = [
  { blockRef: "fastcode/http.route@1.0.0", block: httpRoute },
  { blockRef: "fastcode/http.response@1.0.0", block: httpResponse },
  { blockRef: "fastcode/data.transform@1.0.0", block: dataTransform },
  { blockRef: "fastcode/data.validate@1.0.0", block: dataValidate },
  { blockRef: "fastcode/logic.if@1.0.0", block: logicIf },
  { blockRef: "fastcode/logic.switch@1.0.0", block: logicSwitch },
  { blockRef: "fastcode/error.tryCatch@1.0.0", block: errorCatch },
  { blockRef: "fastcode/control.parallel@1.0.0", block: controlParallel },
  { blockRef: "fastcode/control.join@1.0.0", block: controlJoin },
  { blockRef: "fastcode/control.rateLimit@1.0.0", block: controlRateLimit },
  { blockRef: "fastcode/control.retry@1.0.0", block: controlRetry },
  { blockRef: "fastcode/control.circuit@1.0.0", block: controlCircuit },
  { blockRef: "fastcode/control.loop@1.0.0", block: controlLoop },
  { blockRef: "fastcode/data.map@1.0.0", block: dataMap },
  { blockRef: "fastcode/data.reduce@1.0.0", block: dataReduce },
  { blockRef: "fastcode/data.loop@1.0.0", block: dataLoop },
  { blockRef: "fastcode/debug.log@1.0.0", block: debugLog },
  { blockRef: "fastcode/debug.constant@1.0.0", block: debugConstant },
  { blockRef: "fastcode/custom.function@1.0.0", block: customFunction }
];
