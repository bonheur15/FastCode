#!/usr/bin/env bun
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { resolve, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { BlockRegistry, builtInBlocks, executeFlow, generateNodeProject } from "@fastcode/runtime";

const [command, ...args] = process.argv.slice(2);

switch (command) {
  case "init":
    await initProject(args[0]);
    break;
  case "dev":
    await devProject(args[0]);
    break;
  case "run":
    await runFlow(args[0], args);
    break;
  case "add":
    await addPackage(args[0]);
    break;
  case "codegen":
    await codegenProject(args[0]);
    break;
  case "export":
    await exportProject(args[0]);
    break;
  default:
    printHelp();
    break;
}

async function initProject(targetPath = ".") {
  const root = resolve(process.cwd(), targetPath);
  await mkdir(root, { recursive: true });
  await mkdir(join(root, "flows"), { recursive: true });
  await mkdir(join(root, "blocks/custom"), { recursive: true });
  await mkdir(join(root, "schemas"), { recursive: true });
  await mkdir(join(root, "tests"), { recursive: true });
  await mkdir(join(root, "env"), { recursive: true });
  await mkdir(join(root, "package-locks"), { recursive: true });
  await mkdir(join(root, "generated/node"), { recursive: true });

  const fastcodeJson = {
    name: basename(root),
    id: `proj_${Date.now()}`,
    version: "0.1.0",
    runtime: { mode: "interpreted", defaultPort: 3000 },
    codegen: { target: "node", language: "ts", outDir: "generated/node" },
    sync: { enabled: false, cloudOrgId: null }
  };

  await writeFile(join(root, "fastcode.json"), JSON.stringify(fastcodeJson, null, 2));
  await writeFile(
    join(root, "flows/hello.flow.json"),
    JSON.stringify(
      {
        id: "flow_hello",
        name: "Hello API",
        entry: "node_http_in",
        nodes: [
          {
            id: "node_http_in",
            kind: "input",
            blockRef: "fastcode/http.route@1.0.0",
            config: { method: "GET", path: "/hello/:name" }
          },
          {
            id: "node_transform",
            kind: "process",
            blockRef: "fastcode/data.transform@1.0.0",
            config: {
              mapping: {
                message: "Hello, ${name}!",
                receivedAt: { const: "NOW" }
              }
            }
          },
          {
            id: "node_http_out",
            kind: "output",
            blockRef: "fastcode/http.response@1.0.0",
            config: { status: 200 }
          }
        ],
        edges: [
          {
            id: "edge_params",
            from: { node: "node_http_in", port: "params" },
            to: { node: "node_transform", port: "input" }
          },
          {
            id: "edge_body",
            from: { node: "node_transform", port: "output" },
            to: { node: "node_http_out", port: "body" }
          }
        ]
      },
      null,
      2
    )
  );
  await writeFile(join(root, "env/env.example"), "FASTCODE_ENV=local\n");
  await writeFile(join(root, "package-locks/fastcode.lock.json"), JSON.stringify({ packages: [] }, null, 2));
  await writeFile(join(root, ".gitignore"), "generated/\nsecrets/\nnode_modules/\n");
  console.log(`Initialized FastCode project at ${root}`);
}

async function devProject(projectPath?: string) {
  const root = resolve(process.cwd(), projectPath ?? ".");
  const repoRoot = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
  const child = spawn("bun", ["run", "apps/local-daemon/src/index.ts"], {
    cwd: repoRoot,
    env: { ...process.env, FASTCODE_PROJECT: root },
    stdio: "inherit"
  });
  child.on("exit", (code) => process.exit(code ?? 0));
}

async function runFlow(flowArg?: string, restArgs: string[] = []) {
  if (!flowArg) {
    console.error("Flow path or id required");
    process.exit(1);
  }
  const inputIndex = restArgs.findIndex((arg) => arg === "--input");
  const inputPath = inputIndex >= 0 ? restArgs[inputIndex + 1] : undefined;
  const root = resolve(process.cwd());
  const flowPath = flowArg.endsWith(".json") ? resolve(flowArg) : resolve(root, "flows", `${flowArg}.flow.json`);
  const raw = await readFile(flowPath, "utf-8");
  const flow = JSON.parse(raw);
  const input = inputPath ? JSON.parse(await readFile(resolve(inputPath), "utf-8")) : {};
  const registry = new BlockRegistry();
  for (const entry of builtInBlocks) registry.register(entry.blockRef, entry.block);
  const result = await executeFlow({ flow, registry, input, ctx: { requestId: `cli_${Date.now()}` } });
  console.log(JSON.stringify(result, null, 2));
}

async function addPackage(packageName?: string) {
  if (!packageName) {
    console.error("Package name required");
    process.exit(1);
  }
  console.log(`Package install for ${packageName} is not automated in this build.`);
  console.log("Add it to your project dependencies, then restart the daemon.");
}

async function codegenProject(projectPath?: string) {
  const root = resolve(process.cwd(), projectPath ?? ".");
  const raw = await readFile(join(root, "fastcode.json"), "utf-8");
  const config = JSON.parse(raw);
  await generateNodeProject({ projectRoot: root, outDir: config.codegen?.outDir ?? "generated/node" });
  console.log(`Generated Node project at ${join(root, config.codegen?.outDir ?? "generated/node")}`);
}

async function exportProject(projectPath?: string) {
  const root = resolve(process.cwd(), projectPath ?? ".");
  await mkdir(join(root, "exports"), { recursive: true });
  const target = join(root, "exports/fastcode-export.json");
  const config = JSON.parse(await readFile(join(root, "fastcode.json"), "utf-8"));
  const flowsDir = resolve(root, "flows");
  const flowFiles = (await readdir(flowsDir)).filter((file) => file.endsWith(".flow.json"));
  const flows = [];
  for (const file of flowFiles) {
    flows.push(JSON.parse(await readFile(join(flowsDir, file), "utf-8")));
  }
  await writeFile(target, JSON.stringify({ config, flows }, null, 2));
  console.log(`Exported project snapshot to ${target}`);
}

function printHelp() {
  console.log(`FastCode CLI

Commands:
  init [path]        Initialize a new project
  dev [path]         Start local daemon + studio
  run <flow>         Run a flow JSON (use --input file.json)
  add <package>      Register a block package (manual install)
  codegen [path]     Generate a Node project
  export [path]      Export a project snapshot
`);
}
