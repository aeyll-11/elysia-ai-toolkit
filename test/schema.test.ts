import { expect, test } from "bun:test";
import { toJSONSchema } from "../src/schema";
import type { JSONSchema7 } from "json-schema";
import { t } from "elysia";

test("TypeBox -> JSON Schema", () => {
  const schema = t.Object({
    name: t.String(),
    age: t.Number(),
    title: t.Optional(t.String()),
  });

  const expected: JSONSchema7 = {
    type: "object",
    properties: {
      name: { type: "string" },
      age: { type: "number" },
      title: { type: "string" },
    },
    required: ["name", "age"],
    // OpenAI strict structured output requires this on every object.
    additionalProperties: false,
  };

  const jsonSchema = toJSONSchema(schema);

  expect(jsonSchema).toEqual(expected);
});

test("TypeBox -> JSON Schema: closes nested objects and object arrays", () => {
  const schema = t.Object({
    user: t.Object({ id: t.Number() }),
    tags: t.Array(t.Object({ name: t.String() })),
  });

  const out = toJSONSchema(schema) as any;
  expect(out.additionalProperties).toBe(false);
  expect(out.properties.user.additionalProperties).toBe(false);
  expect(out.properties.tags.items.additionalProperties).toBe(false);
});

test("TypeBox -> JSON Schema: respects an explicit additionalProperties: true", () => {
  const schema = t.Object({ a: t.String() }, { additionalProperties: true });
  const out = toJSONSchema(schema) as any;
  expect(out.additionalProperties).toBe(true);
});

test("TypeBox -> JSON Schema: unwraps Elysia integer coercion union (OpenAI strict)", () => {
  const schema = t.Object({ score: t.Integer({ minimum: 1, maximum: 10 }) });
  const score = (toJSONSchema(schema) as any).properties.score;

  // Elysia wraps t.Integer in `anyOf: [ {type:string,...}, {type:integer} ]`
  // with a `default`; OpenAI strict rejects both. Collapse to the real branch.
  expect(score.anyOf).toBeUndefined();
  expect(score.default).toBeUndefined();
  expect(score.type).toBe("integer");
  expect(score.minimum).toBe(1);
  expect(score.maximum).toBe(10);
});

test("TypeBox -> JSON Schema: plain t.Integer() -> { type: 'integer' }", () => {
  const out = toJSONSchema(t.Object({ n: t.Integer() })) as any;
  expect(out.properties.n).toEqual({ type: "integer" });
});

test("Zod -> JSON Schema", () => {
  let z: typeof import("zod");
  try {
    z = require("zod");
  } catch {
    throw new Error(
      "Zod is not installed. Run `bun add zod` to install it.",
    );
  }

  const schema = z.object({
    name: z.string(),
    age: z.number(),
    title: z.string().optional(),
  });

  const expected: JSONSchema7 = {
    $schema: "http://json-schema.org/draft-07/schema#",
    type: "object",
    properties: {
      name: { type: "string" },
      age: { type: "number" },
      title: { type: "string" },
    },
    required: ["name", "age"],
    additionalProperties: false,
  };

  const jsonSchema = toJSONSchema(schema);
  console.log(jsonSchema);
  expect(jsonSchema).toEqual(expected);
});
