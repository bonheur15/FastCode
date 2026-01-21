import type { RegisteredBlock } from "./types";

export class BlockRegistry {
  private registry = new Map<string, RegisteredBlock>();

  register(blockRef: string, block: RegisteredBlock) {
    this.registry.set(blockRef, block);
  }

  get(blockRef: string): RegisteredBlock {
    const block = this.registry.get(blockRef);
    if (!block) {
      throw new Error(`Block not found: ${blockRef}`);
    }
    return block;
  }

  list(): RegisteredBlock[] {
    return Array.from(this.registry.values());
  }
}
