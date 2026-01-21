import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { BlockRegistry, builtInBlocks, executeFlow, generateNodeProject } from "@fastcode/runtime";
import type { FlowDefinition, RegisteredBlock } from "@fastcode/runtime";

const projectRoot = resolve(process.env.FASTCODE_PROJECT ?? "examples/hello-fastcode");
const studioRoot = resolve("apps/studio/public");

const registry = new BlockRegistry();
for (const entry of builtInBlocks) {
  registry.register(entry.blockRef, entry.block);
}
await registerCustomBlocks();

const server = Bun.serve({
  port: Number(process.env.PORT ?? 8787),
  fetch: async (req) => {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api")) {
      return handleApi(req, url);
    }
    return serveStudio(url.pathname);
  }
});

console.log(`FastCode daemon running on http://localhost:${server.port}`);

async function handleApi(req: Request, url: URL) {
  if (req.method === "GET" && url.pathname === "/api/project") {
    const project = await readJson(join(projectRoot, "fastcode.json"));
    return json(project);
  }

  if (req.method === "GET" && url.pathname === "/api/flows") {
    const flows = await listFlows();
    return json(flows);
  }

  if (req.method === "GET" && url.pathname.startsWith("/api/flows/")) {
    const flowId = url.pathname.split("/").pop() ?? "";
    const flow = await loadFlow(flowId);
    return flow ? json(flow) : json({ error: "Flow not found" }, 404);
  }

  if (req.method === "PUT" && url.pathname.startsWith("/api/flows/")) {
    const flowId = url.pathname.split("/").pop() ?? "";
    const body = await req.json().catch(() => null);
    if (!body) return json({ error: "Invalid JSON payload" }, 400);
    const filePath = await resolveFlowFile(flowId);
    if (!filePath) return json({ error: "Flow not found" }, 404);
    await Bun.write(filePath, JSON.stringify(body, null, 2));
    return json({ ok: true });
  }

  if (req.method === "POST" && url.pathname.startsWith("/api/flows/") && url.pathname.endsWith("/run")) {
    const flowId = url.pathname.split("/")[3];
    const body = await req.json().catch(() => ({}));
    const flow = await loadFlow(flowId);
    if (!flow) return json({ error: "Flow not found" }, 404);
    try {
      const result = await executeFlow({ flow, registry, input: body.input ?? {}, ctx: body.ctx });
      return json(result);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : String(error) }, 500);
    }
  }

  if (req.method === "POST" && url.pathname === "/api/codegen") {
    const config = await readJson(join(projectRoot, "fastcode.json"));
    await generateNodeProject({ projectRoot, outDir: config.codegen?.outDir ?? "generated/node" });
    return json({ ok: true, outDir: config.codegen?.outDir ?? "generated/node" });
  }

  if (req.method === "GET" && url.pathname === "/api/blocks") {
    const blocks = registry.list().map((block) => ({
      id: block.id,
      displayName: block.displayName,
      version: block.version,
      category: block.category ?? null,
      kind: block.kind,
      purity: block.purity,
      inputPorts: block.inputPorts,
      outputPorts: block.outputPorts,
      configSchema: block.configSchema ?? null,
      ui: block.ui ?? null
    }));
    return json(blocks);
  }

  if (req.method === "POST" && url.pathname === "/api/packages/install") {
    return json({ error: "Package install not available in local daemon" }, 501);
  }

  if (req.method === "POST" && url.pathname === "/api/blocks/custom") {
    const body = await req.json().catch(() => null);
    if (!body?.id || !body?.displayName) return json({ error: "Missing id/displayName" }, 400);
    try {
      const created = await createCustomBlock(body.id, body.displayName);
      return json(created);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : String(error) }, 500);
    }
  }

  return json({ error: "Not found" }, 404);
}

async function serveStudio(pathname: string) {
  const filePath = resolve(studioRoot, pathname === "/" ? "index.html" : pathname.slice(1));
  const file = Bun.file(filePath);
  if (await file.exists()) {
    return new Response(file);
  }
  const fallback = Bun.file(resolve(studioRoot, "index.html"));
  if (await fallback.exists()) return new Response(fallback);
  return new Response("Studio not built", { status: 404 });
}

async function listFlows() {
  const flowsDir = join(projectRoot, "flows");
  const files = (await readdir(flowsDir)).filter((file) => file.endsWith(".flow.json"));
  const flows = [] as Array<{ id: string; name: string; file: string }>;
  for (const file of files) {
    const raw = await readFile(join(flowsDir, file), "utf-8");
    const flow = JSON.parse(raw) as FlowDefinition;
    flows.push({ id: flow.id, name: flow.name, file });
  }
  return flows;
}

async function loadFlow(flowId: string) {
  const flowsDir = join(projectRoot, "flows");
  const files = (await readdir(flowsDir)).filter((file) => file.endsWith(".flow.json"));
  for (const file of files) {
    const raw = await readFile(join(flowsDir, file), "utf-8");
    const flow = JSON.parse(raw) as FlowDefinition;
    if (flow.id === flowId || file === flowId || file === `${flowId}.flow.json`) {
      return flow;
    }
  }
  return null;
}

async function resolveFlowFile(flowId: string) {
  const flowsDir = join(projectRoot, "flows");
  const files = (await readdir(flowsDir)).filter((file) => file.endsWith(".flow.json"));
  for (const file of files) {
    const raw = await readFile(join(flowsDir, file), "utf-8");
    const flow = JSON.parse(raw) as FlowDefinition;
    if (flow.id === flowId || file === flowId || file === `${flowId}.flow.json`) {
      return join(flowsDir, file);
    }
  }
  return null;
}

async function registerCustomBlocks() {
  const customDir = join(projectRoot, "blocks/custom");
  const files = await readdir(customDir).catch(() => [] as string[]);
  const metas = files.filter((file) => file.endsWith(".meta.json"));
  for (const metaFile of metas) {
    const meta = await readJson(join(customDir, metaFile));
    const base = metaFile.replace(/\.meta\.json$/, "");
    const scriptFile = files.find((file) => file === `${base}.block.ts` || file === `${base}.block.js`);
    if (!scriptFile) continue;
    const moduleUrl = pathToFileURL(join(customDir, scriptFile)).href;
    const mod = await import(moduleUrl);
    const run = mod.run as RegisteredBlock["run"] | undefined;
    if (!run) continue;
    const blockRef = `local/custom.${meta.id}@${meta.version}`;
    registry.register(blockRef, { ...meta, run });
  }
}

async function createCustomBlock(id: string, displayName: string) {
  const safeId = id.trim();
  if (!/^[a-zA-Z][\w-]*$/.test(safeId)) {
    throw new Error("Invalid block id");
  }
  const customDir = join(projectRoot, "blocks/custom");
  const metaPath = join(customDir, `${safeId}.meta.json`);
  const blockPath = join(customDir, `${safeId}.block.ts`);
  const meta = {
    id: safeId,
    displayName,
    version: "0.1.0",
    kind: "process",
    purity: "effectful",
    inputPorts: {
      input: { type: "object", additionalProperties: true }
    },
    outputPorts: {
      output: { type: "object", additionalProperties: true }
    },
    configSchema: {
      type: "object",
      properties: {
        note: { type: "string" }
      }
    }
  };
  const blockCode = `export async function run({ input, ctx, config }) {\n  return { output: input };\n}\n`;
  await Bun.write(metaPath, JSON.stringify(meta, null, 2));
  await Bun.write(blockPath, blockCode);
  await registerCustomBlocks();
  return { ok: true, id: safeId };
}

async function readJson(path: string) {
  return JSON.parse(await readFile(path, "utf-8"));
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "content-type": "application/json" }
  });
}
