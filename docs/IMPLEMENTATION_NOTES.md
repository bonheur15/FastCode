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
  - Control “action” edges for downstream execution (`control.retry`, `control.circuit`, `control.rateLimit`, `control.loop`)
- Mapping utilities support JSONPath-like selectors and string templates.

### Built-in blocks
- HTTP: `http.route`, `http.response`.
- Data: `data.transform`, `data.validate`, `data.map`, `data.reduce`, `data.loop`.
- Logic/control: `logic.if`, `logic.switch`, `control.parallel`, `control.join`.
- Error handling: `error.tryCatch`.
- Reliability: `control.retry` (backoff), `control.circuit` (circuit breaker), `control.rateLimit` (token bucket).
- Iteration: `control.loop` (executes downstream node per item).
- Debug: `debug.log`, `debug.constant`.
- Custom JS: `custom.function` with in-config JS body.

### Manifest-based blocks
- `fastcode.manifest.json` loader can register packaged blocks.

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
  - `PUT /api/flows/:id` (save flow edits)
  - `POST /api/flows/:id/run`
  - `POST /api/codegen`
  - `GET /api/blocks`
  - `POST /api/blocks/custom` (create custom block)
- Serves Studio assets from `apps/studio/public`.
- Registers built-in blocks and custom blocks from `blocks/custom`.

### CLI
- `fastcode init` to create a project folder with starter flow.
- `fastcode dev` to run the local daemon and serve Studio.
- `fastcode run` to execute a flow with optional input.
- `fastcode codegen` to generate a Node project.
- `fastcode export` to snapshot project config + flows.

### Studio UI (advanced canvas)
- Fullscreen canvas workspace with optional side panels.
- Visual node/edge canvas with drag, zoom, pan, and edge wiring.
- Multi-select, box select, and group drag.
- Minimap, grid snapping, zoom-to-fit.
- Port type badges and compatibility warnings.
- Block library with search, categories, drag-and-drop, and schema hover previews.
- Node inspector with config form fields and JSON formatter.
- Flow run panel with JSON formatter and trace results.
- Context menu for node/edge actions.
- Undo/redo history.
- Custom block creator button (writes block template to disk).

## Skipped or incomplete

- Sync system (per request, not implemented).
- Visual diff viewer for flow version history.
- Secrets vault and encrypted storage are not implemented.
- Package installer and dependency resolution are stubbed.
- Automated tests and fixtures are not yet implemented.
- Advanced schema editors (syntax highlighting, linting) are not yet implemented.

## Improvements and next steps

### Runtime
- Add strict port type validation + coercion strategy.
- Execute parallel branches concurrently with real scheduling.
- Add memoization for pure blocks.
- Add per-block permissions enforcement (network/fs/env).
- Add structured tracing storage for replay/debugger.

### Control semantics
- Loop map with parallel batching and concurrency limits.
- Retry/circuit metrics (open/half-open transitions) + UI indicators.
- Eventual consistency retries with jitter strategy controls.

### Blocks
- Add official DB packs (Postgres/MySQL/Mongo) with typed schemas.
- Add HTTP client, queue, cron, webhook input blocks.
- Add Guard/auth blocks with role/permission checks.
- Add built-in JSON schema builder helpers.

### Studio
- Add keyboard shortcuts (undo/redo, delete, focus).
- Add inline JSON linting with error markers.
- Add visual edge labels (e.g., `action`) and per-edge mapping UI.
- Add layout presets and auto-arrange strategies.
- Add a timeline debugger with step-through and replay.
- Add node grouping, annotations, and comments.

### Codegen
- Generate typed TypeScript per flow instead of JSON-only output.
- Add adapters for Fastify/Hono/Express.
- Bundle output with Bun/esbuild and produce a single deploy artifact.

### CLI/Daemon
- Package install with manifest caching and version pinning.
- Import/export zip bundles.
- Flow tests and fixtures runner with assertions.

### Security
- Secrets manager with encrypted local file.
- Output masking for sensitive fields.
- Safe mode for custom JS blocks with sandboxing.

## Known limitations
- Control blocks use in-memory state (rate-limit and circuit breaker reset on daemon restart).
- The executor requires inputs only for connected ports; missing optional ports may still be `undefined`.
- Control action edges execute a single downstream node; multi-target actions are not yet supported.
- Custom JS blocks run unrestricted code (safe mode not implemented).

