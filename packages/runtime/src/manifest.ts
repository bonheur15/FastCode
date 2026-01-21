import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { BlockDefinition, RegisteredBlock } from "./types";
import { BlockRegistry } from "./registry";

export type ManifestBlock = BlockDefinition & {
  entry: {
    file: string;
    export: string;
  };
};

export type BlockManifest = {
  package: {
    name: string;
    version: string;
    description?: string;
  };
  blocks: ManifestBlock[];
};

export async function loadManifest(manifestPath: string): Promise<BlockManifest> {
  const raw = await readFile(manifestPath, "utf-8");
  return JSON.parse(raw) as BlockManifest;
}

export async function registerManifestBlocks(registry: BlockRegistry, manifestPath: string) {
  const manifest = await loadManifest(manifestPath);
  const baseDir = dirname(manifestPath);
  for (const block of manifest.blocks) {
    const entryPath = resolve(baseDir, block.entry.file);
    const moduleUrl = pathToFileURL(entryPath).href;
    const mod = await import(moduleUrl);
    const runner = mod[block.entry.export] as RegisteredBlock["run"] | undefined;
    if (!runner) {
      throw new Error(`Missing export ${block.entry.export} for block ${block.id}`);
    }
    const blockRef = `${manifest.package.name}/${block.id}@${manifest.package.version}`;
    registry.register(blockRef, { ...block, run: runner });
  }
}
