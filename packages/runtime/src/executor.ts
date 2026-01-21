import type {
  FlowDefinition,
  FlowResult,
  FlowNode,
  RegisteredBlock,
  RuntimeContext,
  ExecutionTrace
} from "./types";
import { applyMapping } from "./mapping";
import { SchemaValidator } from "./validation";
import { BlockRegistry } from "./registry";

const CTX_PORTS = new Set(["ctx", "context"]);
const ACTION_PORT = "action";
const CONTROL_ACTION_BLOCKS = new Set(["control.retry", "control.circuit", "control.rateLimit", "control.loop"]);

function isReady(
  node: FlowNode,
  block: RegisteredBlock,
  inputs: Map<string, Record<string, unknown>>,
  ctx: RuntimeContext,
  requiredPorts: Set<string>
) {
  const current = inputs.get(node.id) ?? {};
  for (const port of requiredPorts) {
    if (CTX_PORTS.has(port)) {
      continue;
    }
    if (!(port in current)) {
      return false;
    }
  }
  if (Object.keys(block.inputPorts).some((port) => CTX_PORTS.has(port))) {
    current.ctx = ctx;
    inputs.set(node.id, current);
  }
  return true;
}

export async function executeFlow(args: {
  flow: FlowDefinition;
  registry: BlockRegistry;
  input?: Record<string, unknown>;
  ctx?: RuntimeContext;
}): Promise<FlowResult> {
  const ctx: RuntimeContext = {
    requestId: args.ctx?.requestId ?? `req_${Date.now()}`,
    traceId: args.ctx?.traceId,
    env: args.ctx?.env ?? process.env,
    logger: args.ctx?.logger ?? console,
    auth: args.ctx?.auth,
    now: args.ctx?.now ?? (() => Date.now())
  };

  const validator = new SchemaValidator();
  const nodes = args.flow.nodes;
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const inputs = new Map<string, Record<string, unknown>>();
  const outputs = new Map<string, Record<string, unknown>>();
  const traces: ExecutionTrace[] = [];

  if (args.flow.entry && args.input) {
    inputs.set(args.flow.entry, { ...args.input });
  }

  const edgesByFrom = new Map<string, typeof args.flow.edges>();
  const edgesByFromPort = new Map<string, Map<string, typeof args.flow.edges>>();
  const requiredPortsByNode = new Map<string, Set<string>>();
  for (const edge of args.flow.edges) {
    const list = edgesByFrom.get(edge.from.node) ?? [];
    list.push(edge);
    edgesByFrom.set(edge.from.node, list);
    const portMap = edgesByFromPort.get(edge.from.node) ?? new Map<string, typeof args.flow.edges>();
    const portEdges = portMap.get(edge.from.port) ?? [];
    portEdges.push(edge);
    portMap.set(edge.from.port, portEdges);
    edgesByFromPort.set(edge.from.node, portMap);
    const portSet = requiredPortsByNode.get(edge.to.node) ?? new Set<string>();
    portSet.add(edge.to.port);
    requiredPortsByNode.set(edge.to.node, portSet);
  }

  const executed = new Set<string>();
  async function runNode(node: FlowNode, options?: { propagateErrors?: boolean }) {
    if (executed.has(node.id)) return outputs.get(node.id) ?? {};
    const block = args.registry.get(node.blockRef);
    const nodeInputs = inputs.get(node.id) ?? {};
    const requiredPorts = requiredPortsByNode.get(node.id) ?? new Set<string>();
    if (!isReady(node, block, inputs, ctx, requiredPorts)) {
      throw new Error(`Node ${node.id} is not ready`);
    }

    const trace: ExecutionTrace = {
      nodeId: node.id,
      blockRef: node.blockRef,
      status: "started",
      startedAt: Date.now()
    };
    traces.push(trace);

    try {
      for (const [port, schema] of Object.entries(block.inputPorts)) {
        if (CTX_PORTS.has(port)) continue;
        if (nodeInputs[port] === undefined) continue;
        await validator.validate(schema, nodeInputs[port], `${node.id}.${port}`);
      }

      const shouldInjectAction = CONTROL_ACTION_BLOCKS.has(block.id);
      const injectedInputs = shouldInjectAction && nodeInputs[ACTION_PORT] === undefined
        ? { ...nodeInputs, action: createAction(node) }
        : nodeInputs;

      const result = (await block.run({
        input: injectedInputs,
        ctx,
        config: node.config
      })) as Record<string, unknown> | void;
      const output = result ?? {};

      for (const [port, schema] of Object.entries(block.outputPorts)) {
        if (output[port] === undefined) continue;
        await validator.validate(schema, output[port], `${node.id}.${port}`);
      }

      outputs.set(node.id, output);
      trace.status = "completed";
      trace.endedAt = Date.now();
      trace.outputPreview = output;

      const outbound = edgesByFrom.get(node.id) ?? [];
      for (const edge of outbound) {
        if (shouldInjectAction && edge.from.port === ACTION_PORT) {
          continue;
        }
        const targetNode = nodeMap.get(edge.to.node);
        if (!targetNode) continue;
        const targetInputs = inputs.get(edge.to.node) ?? {};
        if (edge.mapping) {
          targetInputs[edge.to.port] = applyMapping(output, edge.mapping);
        } else {
          targetInputs[edge.to.port] = output[edge.from.port];
        }
        inputs.set(edge.to.node, targetInputs);
      }

      executed.add(node.id);
      return output;
    } catch (error) {
      trace.status = "failed";
      trace.endedAt = Date.now();
      trace.error = { message: error instanceof Error ? error.message : String(error) };

      if (options?.propagateErrors === false) {
        throw error;
      }

      const outbound = edgesByFrom.get(node.id) ?? [];
      const errorEdges = outbound.filter((edge) => edge.from.port === "error");
      if (errorEdges.length) {
        const payload = {
          message: error instanceof Error ? error.message : String(error),
          nodeId: node.id,
          blockRef: node.blockRef
        };
        for (const edge of errorEdges) {
          const targetInputs = inputs.get(edge.to.node) ?? {};
          targetInputs[edge.to.port] = payload;
          inputs.set(edge.to.node, targetInputs);
        }
        executed.add(node.id);
        return {};
      }
      throw error;
    }
  }

  function buildInputForEdge(source: Record<string, unknown>, edge: (typeof args.flow.edges)[number]) {
    if (edge.mapping) {
      return applyMapping(source, edge.mapping);
    }
    return source[edge.from.port];
  }

  function createAction(node: FlowNode) {
    return async (payload?: unknown) => {
      const portMap = edgesByFromPort.get(node.id);
      const actionEdges = portMap?.get(ACTION_PORT) ?? [];
      if (!actionEdges.length) {
        return nodeInputsValue(node.id);
      }
      const targetEdge = actionEdges[0];
      const targetNode = nodeMap.get(targetEdge.to.node);
      if (!targetNode) {
        throw new Error(`Missing action target for ${node.id}`);
      }
      const sourceInput = payload && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : payload !== undefined
          ? { value: payload }
          : (inputs.get(node.id) ?? {});
      const targetInputs = inputs.get(targetNode.id) ?? {};
      targetInputs[targetEdge.to.port] = buildInputForEdge(sourceInput, targetEdge);
      inputs.set(targetNode.id, targetInputs);
      await runNode(targetNode, { propagateErrors: false });
      return outputs.get(targetNode.id) ?? {};
    };
  }

  function nodeInputsValue(nodeId: string) {
    const input = inputs.get(nodeId);
    if (!input) return {};
    return input.input ?? input;
  }

  while (executed.size < nodes.length) {
    const readyNodes = nodes.filter((node) => {
      if (executed.has(node.id)) return false;
      const block = args.registry.get(node.blockRef);
      const requiredPorts = requiredPortsByNode.get(node.id) ?? new Set<string>();
      return isReady(node, block, inputs, ctx, requiredPorts);
    });

    if (!readyNodes.length) {
      const remaining = nodes.filter((node) => !executed.has(node.id)).map((node) => node.id);
      throw new Error(`Flow stalled; missing inputs for nodes: ${remaining.join(", ")}`);
    }

    for (const node of readyNodes) {
      await runNode(node);
    }
  }

  const finalOutputs: Record<string, unknown> = {};
  for (const node of nodes) {
    if (node.kind !== "output") continue;
    const nodeOutput = outputs.get(node.id);
    if (nodeOutput) {
      finalOutputs[node.id] = nodeOutput;
    }
  }

  return { outputs: finalOutputs, traces };
}
