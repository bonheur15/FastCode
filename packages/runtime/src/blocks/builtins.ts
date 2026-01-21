import Ajv from "ajv";
import type { RegisteredBlock } from "../types";
import { applyMapping } from "../mapping";
import { coreSchemaIds } from "@fastcode/schema";

const ajv = new Ajv({ allErrors: true, strict: false });

const anyObjectSchema = {
  type: "object",
  additionalProperties: true
};

const httpRoute: RegisteredBlock = {
  id: "http.route",
  displayName: "HTTP Route",
  version: "1.0.0",
  kind: "input",
  purity: "effectful",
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

export const builtInBlocks: Array<{ blockRef: string; block: RegisteredBlock }> = [
  { blockRef: "fastcode/http.route@1.0.0", block: httpRoute },
  { blockRef: "fastcode/http.response@1.0.0", block: httpResponse },
  { blockRef: "fastcode/data.transform@1.0.0", block: dataTransform },
  { blockRef: "fastcode/data.validate@1.0.0", block: dataValidate },
  { blockRef: "fastcode/logic.if@1.0.0", block: logicIf },
  { blockRef: "fastcode/logic.switch@1.0.0", block: logicSwitch },
  { blockRef: "fastcode/error.tryCatch@1.0.0", block: errorCatch },
  { blockRef: "fastcode/control.parallel@1.0.0", block: controlParallel },
  { blockRef: "fastcode/control.join@1.0.0", block: controlJoin }
];
