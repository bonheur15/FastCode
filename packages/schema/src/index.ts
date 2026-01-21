export type JsonSchema = {
  $id?: string;
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  required?: string[];
  enum?: Array<string | number | boolean | null>;
  additionalProperties?: boolean | JsonSchema;
  description?: string;
};

export type PortSchemaMap = Record<string, JsonSchema>;

export const coreSchemaIds = {
  ctx: "fastcode://schemas/ctx.schema.json"
} as const;

export const coreSchemaPaths = {
  [coreSchemaIds.ctx]: new URL("../schemas/ctx.schema.json", import.meta.url)
};

export function resolveSchemaRef(ref: string): URL | null {
  return coreSchemaPaths[ref as keyof typeof coreSchemaPaths] ?? null;
}
