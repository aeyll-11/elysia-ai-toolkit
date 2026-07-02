import { expect, test } from "bun:test";
import { t } from "elysia";

import { validateOutput } from "../src/structured";
import { SchemaValidationError } from "../src/errors";

test("validateOutput: valid value passes through, typed", () => {
  const schema = t.Object({ score: t.Number(), tag: t.String() });
  const out = validateOutput<{ score: number; tag: string }>(schema, { score: 9, tag: "x" });
  expect(out).toEqual({ score: 9, tag: "x" });
});

test("validateOutput: invalid value -> SchemaValidationError carrying raw + issues", () => {
  const schema = t.Object({ score: t.Number() });
  const bad = { score: "not-a-number" };

  try {
    validateOutput(schema, bad);
    throw new Error("should have thrown");
  } catch (err) {
    expect(err).toBeInstanceOf(SchemaValidationError);
    const e = err as SchemaValidationError;
    expect(e.raw).toEqual(bad);
    expect(e.issues).toBeDefined();
  }
});
