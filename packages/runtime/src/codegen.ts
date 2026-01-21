import { mkdir, writeFile, readFile, readdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { FlowDefinition } from "./types";

export type CodegenOptions = {
  projectRoot: string;
  outDir: string;
};

export async function generateNodeProject(options: CodegenOptions) {
  const flowsDir = resolve(options.projectRoot, "flows");
  const flowFiles = (await readdir(flowsDir)).filter((file) => file.endsWith(".flow.json"));
  const flows: FlowDefinition[] = [];
  for (const file of flowFiles) {
    const raw = await readFile(join(flowsDir, file), "utf-8");
    flows.push(JSON.parse(raw) as FlowDefinition);
  }

  const outRoot = resolve(options.projectRoot, options.outDir);
  const flowOutDir = resolve(outRoot, "flows");
  await mkdir(flowOutDir, { recursive: true });
  for (const flow of flows) {
    await writeFile(join(flowOutDir, `${flow.id}.json`), JSON.stringify(flow, null, 2));
  }
  const routes = flows
    .map((flow) => {
      const entry = flow.nodes.find((node) => node.id === flow.entry);
      if (!entry || entry.blockRef !== "fastcode/http.route@1.0.0") return null;
      const method = String(entry.config?.method ?? "GET").toUpperCase();
      const path = String(entry.config?.path ?? "/");
      return { id: flow.id, method, path };
    })
    .filter(Boolean);
  await writeFile(join(flowOutDir, "index.json"), JSON.stringify(routes, null, 2));

  const serverPath = resolve(outRoot, "src/server.ts");
  await mkdir(dirname(serverPath), { recursive: true });
  await writeFile(serverPath, renderServer());

  await writeFile(
    resolve(outRoot, "package.json"),
    JSON.stringify(
      {
        name: "fastcode-generated",
        type: "module",
        private: true,
        scripts: {
          dev: "node --loader ts-node/esm src/server.ts",
          start: "node dist/server.js"
        },
        dependencies: {
          "@fastcode/runtime": "workspace:*"
        }
      },
      null,
      2
    )
  );

  await writeFile(
    resolve(outRoot, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          module: "ES2022",
          moduleResolution: "bundler",
          outDir: "dist",
          strict: true,
          resolveJsonModule: true
        },
        include: ["src/**/*"]
      },
      null,
      2
    )
  );

  await writeFile(
    resolve(outRoot, "fastcode-runtime.config.json"),
    JSON.stringify({ generatedAt: new Date().toISOString() }, null, 2)
  );
}

function renderServer() {
  return `import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BlockRegistry, builtInBlocks, executeFlow } from "@fastcode/runtime";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const flowsDir = join(__dirname, "../flows");

const registry = new BlockRegistry();
for (const entry of builtInBlocks) {
  registry.register(entry.blockRef, entry.block);
}

async function loadFlow(flowId) {
  const raw = await readFile(join(flowsDir, flowId + ".json"), "utf-8");
  return JSON.parse(raw);
}

function matchPath(pattern, path) {
  const keys = [];
  const regex = new RegExp("^" + pattern.replace(/:[^/]+/g, (segment) => {
    keys.push(segment.slice(1));
    return "([^/]+)";
  }) + "$");
  const match = path.match(regex);
  if (!match) return null;
  const params = {};
  keys.forEach((key, index) => {
    params[key] = decodeURIComponent(match[index + 1]);
  });
  return params;
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

const server = createServer(async (req, res) => {
  if (!req.url) {
    res.writeHead(400);
    res.end();
    return;
  }
  const [path, queryString] = req.url.split("?");
  const flowsIndex = await readFile(join(flowsDir, "index.json"), "utf-8").catch(() => "[]");
  const flowIndex = JSON.parse(flowsIndex);
  const match = flowIndex.find((flow) => flow.method === req.method && matchPath(flow.path, path));
  if (!match) {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
    return;
  }
  const flow = await loadFlow(match.id);
  const params = matchPath(match.path, path) ?? {};
  const query = Object.fromEntries(new URLSearchParams(queryString ?? ""));
  const body = await readBody(req);
  const input = { params, query, body, headers: req.headers };
  try {
    const result = await executeFlow({ flow, registry, input, ctx: { requestId: \`req_\${Date.now()}\` } });
    const outputNodeId = Object.keys(result.outputs)[0];
    const response = outputNodeId ? result.outputs[outputNodeId]?.response : null;
    if (!response) {
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(response.status ?? 200, { "content-type": "application/json", ...(response.headers ?? {}) });
    res.end(typeof response.body === "string" ? response.body : JSON.stringify(response.body));
  } catch (error) {
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  }
});

const port = Number(process.env.PORT || 3000);
server.listen(port, () => {
  console.log(\`FastCode server running on :\${port}\`);
});
`;
}
