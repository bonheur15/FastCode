import Ajv from "ajv";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { coreSchemaPaths, resolveSchemaRef } from "@fastcode/schema";
import type { JsonSchema } from "@fastcode/schema";

export class SchemaValidator {
  private static ajv = new Ajv({ allErrors: true, strict: false });
  private static coreSchemasPromise: Promise<void> | null = null;

  private static async ensureCoreSchemas() {
    if (this.coreSchemasPromise) return this.coreSchemasPromise;
    this.coreSchemasPromise = (async () => {
      for (const [id, url] of Object.entries(coreSchemaPaths)) {
        await this.addSchemaFromUrl(id, url);
      }
    })();
    return this.coreSchemasPromise;
  }

  private static async addSchemaFromUrl(id: string, url: URL) {
    if (this.ajv.getSchema(id)) return;
    const filePath = fileURLToPath(url);
    const raw = await readFile(filePath, "utf-8");
    this.ajv.addSchema(JSON.parse(raw), id);
  }

  async ensureSchema(schema: JsonSchema): Promise<void> {
    await SchemaValidator.ensureCoreSchemas();
    if (!schema.$ref) return;
    const resolved = resolveSchemaRef(schema.$ref);
    if (!resolved) return;
    await SchemaValidator.addSchemaFromUrl(schema.$ref, resolved);
  }

  async validate(schema: JsonSchema, value: unknown, label: string): Promise<void> {
    await this.ensureSchema(schema);
    const validator = SchemaValidator.ajv.compile(schema);
    const valid = validator(value);
    if (!valid) {
      const details = (validator.errors ?? []).map((err) => `${err.instancePath} ${err.message ?? "invalid"}`);
      const message = details.length ? details.join("; ") : "Invalid data";
      throw new Error(`Schema validation failed for ${label}: ${message}`);
    }
  }
}
