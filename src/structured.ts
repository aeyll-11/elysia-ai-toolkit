import { validate } from "./schema";
import { SchemaValidationError } from "./errors";

/**
 * Validate a model's structured output against its schema, returning the typed
 * value or throwing {@link SchemaValidationError} with the raw output and the
 * validation issues attached. Used by the schema path of `runGenerate` to catch
 * schema constraints (e.g. TypeBox `minimum`/`maximum`) that a plain JSON-Schema
 * round-trip may not enforce at the SDK layer.
 */
export const validateOutput = <T = unknown>(schema: object, output: unknown): T => {
  const res = validate<T>(schema, output);
  if (!res.ok) {
    throw new SchemaValidationError("structured output failed validation", {
      raw: output,
      issues: res.issues,
    });
  }
  return res.value;
};
