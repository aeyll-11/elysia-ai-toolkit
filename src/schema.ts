import { createRequire } from "node:module";
import { Kind, type TSchema } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";
import type { JSONSchema7 } from "json-schema";

/** TypeBox schema (what Elysia's `t` produces) — carries the `[Kind]` symbol. */
export const isTypeBox = (x: unknown): x is TSchema =>
  typeof x === "object" && x !== null && Kind in x;

/** Zod v4 schema — every node carries the `_zod` marker. */
export const isZod = (x: unknown): x is { _zod: unknown } =>
  typeof x === "object" && x !== null && "_zod" in x;

const require = createRequire(import.meta.url);

// Lazy-loaded so `zod` stays an optional peer dependency: only required when a
// Zod schema is actually passed.
const zodToJSONSchema = (schema: object): JSONSchema7 => {
  let z: typeof import("zod");
  try {
    z = require("zod");
  } catch {
    throw new Error(
      "A Zod schema was passed but `zod` is not installed. Run `bun add zod`.",
    );
  }
  return z.toJSONSchema(schema as never, {
    target: "draft-7",
  }) as JSONSchema7;
};

// Formats Elysia stamps on the string branch of a numeric/date/bool coercion.
const COERCION_FORMATS = new Set(["integer", "number", "boolean", "date", "date-time"]);

/** A `{ type: "string", ... }` branch Elysia adds only to coerce HTTP input. */
const isCoercionBranch = (b: unknown): boolean => {
  if (b === null || typeof b !== "object") return false;
  const n = b as Record<string, unknown>;
  return (
    n.type === "string" &&
    ("default" in n || (typeof n.format === "string" && COERCION_FORMATS.has(n.format)))
  );
};

/**
 * Strip Elysia's HTTP-coercion cruft that LLM structured output can't use.
 * `t.Integer()` / `t.Numeric()` etc. serialize as
 * `anyOf: [ { type: "string", format, default }, <real schema> ]` — great for
 * query parsing, but OpenAI strict mode rejects the string branch and `default`.
 * Collapse such unions to the real branch and drop every `default`. Mutates and
 * returns `node`.
 */
export const unwrapCoercions = (node: unknown): unknown => {
  if (node === null || typeof node !== "object") return node;
  if (Array.isArray(node)) {
    node.forEach(unwrapCoercions);
    return node;
  }

  const n = node as Record<string, unknown>;

  if (Array.isArray(n.anyOf)) {
    const real = n.anyOf.filter((b) => !isCoercionBranch(b));
    if (real.length !== n.anyOf.length) {
      if (real.length === 1) {
        delete n.anyOf;
        for (const [k, v] of Object.entries(real[0] as Record<string, unknown>)) {
          if (n[k] === undefined) n[k] = v;
        }
      } else {
        n.anyOf = real;
      }
    }
  }

  delete n.default; // OpenAI strict rejects `default`.

  const props = n.properties as Record<string, unknown> | undefined;
  if (props) for (const v of Object.values(props)) unwrapCoercions(v);
  const defs = (n.$defs ?? n.definitions) as Record<string, unknown> | undefined;
  if (defs) for (const v of Object.values(defs)) unwrapCoercions(v);
  for (const key of ["items", "additionalProperties", "not"] as const) {
    if (n[key] && typeof n[key] === "object") unwrapCoercions(n[key]);
  }
  for (const key of ["anyOf", "allOf", "oneOf"] as const) {
    if (Array.isArray(n[key])) unwrapCoercions(n[key]);
  }
  return n;
};

/**
 * Recursively default every object node to `additionalProperties: false`.
 * OpenAI's strict structured-output (and strict tool schemas) reject objects
 * that don't close extra properties. An explicit `additionalProperties` (true,
 * false, or a subschema) is preserved. Mutates and returns `node`.
 */
export const closeObjects = (node: unknown): unknown => {
  if (node === null || typeof node !== "object") return node;

  if (Array.isArray(node)) {
    node.forEach(closeObjects);
    return node;
  }

  const n = node as Record<string, unknown>;

  if (n.type === "object" || n.properties !== undefined) {
    if (n.additionalProperties === undefined) n.additionalProperties = false;
  }

  const props = n.properties as Record<string, unknown> | undefined;
  if (props) for (const v of Object.values(props)) closeObjects(v);

  const defs = (n.$defs ?? n.definitions) as Record<string, unknown> | undefined;
  if (defs) for (const v of Object.values(defs)) closeObjects(v);

  for (const key of ["items", "additionalProperties", "not"] as const) {
    if (n[key] && typeof n[key] === "object") closeObjects(n[key]);
  }
  for (const key of ["anyOf", "allOf", "oneOf"] as const) {
    if (Array.isArray(n[key])) closeObjects(n[key]);
  }
  return n;
};

/**
 * Convert a TypeBox schema (Elysia `t.*`) or a Zod v4 schema to a plain
 * JSON Schema Draft-7 object, with every object closed to extra properties
 * (see {@link closeObjects}) so it satisfies OpenAI strict mode.
 *
 * TypeBox schemas are already JSON-Schema-shaped and only carry extra `Symbol`
 * keys (`[Kind]`, `[Hint]`, ...); `JSON.stringify` drops those, so a round-trip
 * yields a clean, serializable schema. Zod is converted via its native
 * `z.toJSONSchema`.
 */
export const toJSONSchema = (schema: object): JSONSchema7 => {
  if (isTypeBox(schema)) {
    return closeObjects(unwrapCoercions(JSON.parse(JSON.stringify(schema)))) as JSONSchema7;
  }

  if (isZod(schema)) {
    return closeObjects(unwrapCoercions(zodToJSONSchema(schema))) as JSONSchema7;
  }

  throw new Error("toJSONSchema expects a TypeBox (`t.*`) or Zod schema");
};

export type ValidateResult<T = unknown> =
  | { ok: true; value: T }
  | { ok: false; issues: unknown };

/**
 * Validate a value against a TypeBox or Zod schema.
 * TypeBox → `Value.Check` / `Value.Errors`; Zod → `safeParse`.
 */
export const validate = <T = unknown>(schema: object, value: unknown): ValidateResult<T> => {
  if (isTypeBox(schema)) {
    if (Value.Check(schema, value)) return { ok: true, value: value as T };
    return { ok: false, issues: [...Value.Errors(schema, value)] };
  }

  if (isZod(schema)) {
    const res = (schema as unknown as {
      safeParse: (v: unknown) => { success: boolean; data?: T; error?: unknown };
    }).safeParse(value);
    return res.success
      ? { ok: true, value: res.data as T }
      : { ok: false, issues: res.error };
  }

  throw new Error("validate expects a TypeBox (`t.*`) or Zod schema");
};
