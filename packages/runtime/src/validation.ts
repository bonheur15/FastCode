import Ajv from "ajv";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { coreSchemaPaths, resolveSchemaRef } from "@fastcode/schema";
import type { JsonSchema } from "@fastcode/schema";

export class SchemaValidator {
  private ajv = new Ajv({ allErrors: true, strict: false });

  constructor() {
    for (const [id, url] of Object.entries(coreSchemaPaths)) {
      void this.addSchemaFromUrl(id, url);
    }
  }

  private async addSchemaFromUrl(id: string, url: URL) {
    const filePath = fileURLToPath(url);
    const raw = await readFile(filePath, "utf-8");
    this.ajv.addSchema(JSON.parse(raw), id);
  }

  async ensureSchema(schema: JsonSchema): Promise<void> {
    if (!schema.$ref) return;
    const resolved = resolveSchemaRef(schema.$ref);
    if (!resolved) return;
    if (this.ajv.getSchema(schema.$ref)) return;
    await this.addSchemaFromUrl(schema.$ref, resolved);
  }

  async validate(schema: JsonSchema, value: unknown, label: string): Promise<void> {
    await this.ensureSchema(schema);
    const validator = this.ajv.compile(schema);
    const valid = validator(value);
    if (!valid) {
      const details = (validator.errors ?? []).map((err) => `${err.instancePath} ${err.message ?? "invalid"}`);
      const message = details.length ? details.join("; ") : "Invalid data";
      throw new Error(`Schema validation failed for ${label}: ${message}`);
    }
  }
}
