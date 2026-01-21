import type { JsonSchema } from "@fastcode/schema";

export type BlockKind = "input" | "process" | "output" | "control";
export type BlockPurity = "pure" | "effectful";

export type BlockConfigSchema = JsonSchema;

export type BlockDefinition = {
  id: string;
  displayName: string;
  version: string;
  kind: BlockKind;
  purity: BlockPurity;
  category?: string;
  inputPorts: Record<string, JsonSchema>;
  outputPorts: Record<string, JsonSchema>;
  configSchema?: BlockConfigSchema;
  ui?: {
    configForm?: Array<{ key: string; control: string; language?: string }>;
    docs?: { summary?: string; examples?: Array<{ title: string; config: unknown }> };
  };
  security?: {
    needs?: string[];
    network?: boolean;
    filesystem?: boolean;
    env?: string[];
  };
};

export type BlockEntry = (args: {
  input: Record<string, unknown>;
  ctx: RuntimeContext;
  config: Record<string, unknown> | undefined;
  signal?: AbortSignal;
}) => Promise<Record<string, unknown> | void>;

export type RegisteredBlock = BlockDefinition & { run: BlockEntry };

export type FlowNode = {
  id: string;
  kind: BlockKind;
  blockRef: string;
  config?: Record<string, unknown>;
};

export type FlowEdge = {
  id: string;
  from: { node: string; port: string };
  to: { node: string; port: string };
  mapping?: Record<string, unknown>;
};

export type FlowDefinition = {
  id: string;
  name: string;
  entry: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  settings?: {
    timeoutMs?: number;
    retries?: number;
  };
};

export type RuntimeContext = {
  requestId: string;
  traceId?: string;
  env?: Record<string, string | undefined>;
  logger?: {
    info: (message: string, meta?: Record<string, unknown>) => void;
    warn: (message: string, meta?: Record<string, unknown>) => void;
    error: (message: string, meta?: Record<string, unknown>) => void;
  };
  auth?: Record<string, unknown>;
  now?: () => number;
};

export type ExecutionTrace = {
  nodeId: string;
  blockRef: string;
  status: "started" | "completed" | "failed";
  startedAt: number;
  endedAt?: number;
  error?: { message: string; code?: string };
  outputPreview?: Record<string, unknown>;
};

export type FlowResult = {
  outputs: Record<string, unknown>;
  traces: ExecutionTrace[];
};
