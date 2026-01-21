# FastCode

FastCode is a visual, type-safe backend builder that runs locally and compiles to real Node.js code.

## Quick start

```bash
bun install
bun run packages/cli/src/index.ts init examples/hello-fastcode
bun run packages/cli/src/index.ts dev examples/hello-fastcode
```

Then open `http://localhost:8787` for the Studio.

## CLI commands

```bash
fastcode init [path]        Create a FastCode project
fastcode dev [path]         Start local daemon + Studio UI
fastcode run <flow>         Run a flow JSON (use --input file.json)
fastcode codegen [path]     Generate Node runtime output
fastcode export [path]      Export a snapshot archive
```

## Project format

- `fastcode.json` project metadata
- `flows/*.flow.json` typed graph definitions
- `blocks/custom/*` custom block code + metadata
- `schemas/*` reusable JSON schema types

## Notes

- Cloud sync is intentionally disabled in this build.
- Runtime and codegen are Node-compatible; the daemon and Studio are Bun-first.
