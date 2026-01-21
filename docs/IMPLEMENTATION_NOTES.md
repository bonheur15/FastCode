# FastCode Implementation Notes

This document summarizes what is implemented, what is intentionally skipped (or incomplete), and improvements that can be added.

## Implemented

### Monorepo layout
- Workspace structure with `apps/`, `packages/`, and `examples/`.
- Example project at `examples/hello-fastcode` with `fastcode.json` and a sample flow.

### Runtime engine
- `BlockRegistry` for block resolution.
- `executeFlow` graph runtime with:
  - Input propagation through edges
  - Mapping support
  - Validation via JSON Schema (AJV)
  - Trace capture (start/end/error)
  - Basic error routing when edges use `error` port
- Mapping utilities support JSONPath-like selectors and string templates.
- Built-in block set:
  - HTTP route input
  - HTTP response output
  - data.transform
  - data.validate
  - logic.if
  - logic.switch
  - error.tryCatch
  - control.parallel (pass-through)
  - control.join (pairwise merge)
- Manifest loader that can register blocks from `fastcode.manifest.json` packages.

### Code generation (Node)
- Generates `generated/node` output:
  - Flow JSON files
  - Route index for HTTP flows
  - `server.ts` that mounts the runtime and routes
  - `package.json`, `tsconfig.json`, and a runtime config file

### Local daemon
- Bun-based local API server:
  - `GET /api/project`
  - `GET /api/flows`
  - `GET /api/flows/:id`
  - `POST /api/flows/:id/run`
  - `POST /api/codegen`
  - `GET /api/blocks`
- Serves Studio assets from `apps/studio/public`.
- Registers built-in blocks and custom blocks from `blocks/custom`.

### CLI
- `fastcode init` to create a project folder with starter flow.
- `fastcode dev` to run the local daemon and serve Studio.
- `fastcode run` to execute a flow with optional input.
- `fastcode codegen` to generate a Node project.
- `fastcode export` to snapshot project config + flows.

### Studio UI (shell)
- Read-only UI that lists project metadata, flows, blocks.
- Flow inspector with run panel.
- Theming and layout for desktop/mobile.

## Skipped or incomplete

- Sync system (per your request, not implemented).
- Visual canvas editor for wiring nodes and ports (current Studio is view/run only).
- Advanced block packs (DB, queue, cache, file storage, email/SMS) are not included.
- Rate-limit, retry/backoff, circuit breaker, loop/map/reduce are not implemented.
- Secrets vault and encrypted storage are not implemented.
- Versioning UI and flow history diff are not implemented.
- Package installer and dependency resolution are stubbed.
- Automated tests and fixtures are not yet implemented.

## Improvements and next steps

### Runtime
- Add dependency graph scheduling to enable real parallelism.
- Add retries/backoff and circuit breaker policies.
- Add policy-based block permission enforcement.
- Extend mapping with transforms like `toString`, `toNumber`, `pick`, `omit`.
- Add memoization for pure blocks.

### Blocks
- Add DB blocks via manifests (`@fastcode/db-postgres`, etc.).
- Add HTTP client, queue, cron, webhook input blocks.
- Add array/map/reduce blocks and guard blocks.

### Studio
- Implement canvas editing (node graph, ports, drag/connect).
- Add block config forms and schema-aware editors.
- Add version history and diff tooling.
- Add debugger timeline with step-through and replay.

### Codegen
- Generate typed TS flow code instead of JSON-only output.
- Add adapter layers for Fastify/Hono/Express.
- Bundle output with Bun/esbuild.

### CLI/Daemon
- Add package install flow and cache manifests.
- Add flow tests and fixtures runner.
- Add export to zip and import.

### Security
- Secrets manager with encrypted local file.
- Output masking for sensitive fields.
- Policy enforcement for block security declarations.

## Known limitations
- The executor currently requires all input ports (except ctx) to be present before executing a node.
- Control blocks are basic and do not create true branches or loops yet.
- The generated server expects one output response; multi-output handling is minimal.

