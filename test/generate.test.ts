import { expect, test } from "bun:test";
import { MockLanguageModelV3 } from "ai/test";
import type { LanguageModelV3GenerateResult } from "@ai-sdk/provider";
import { t } from "elysia";

import { createAI, type AIConfig } from "../src/registry";
import { RateLimitedError, SchemaValidationError } from "../src/errors";

const result = (
  text: string,
  input: number | undefined = 3,
  output: number | undefined = 7,
): LanguageModelV3GenerateResult => ({
  content: [{ type: "text", text }],
  finishReason: { unified: "stop", raw: "stop" },
  usage: {
    inputTokens: { total: input, noCache: input, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: output, text: output, reasoning: undefined },
  },
  warnings: [],
});

const withModel = (doGenerate: () => Promise<LanguageModelV3GenerateResult>) => {
  const model = new MockLanguageModelV3({ doGenerate });
  const config: AIConfig = {
    providers: { mock: () => model },
    models: { default: "mock:test" },
  };
  return createAI(config);
};

test("generate: plain text result mapped", async () => {
  const ai = withModel(async () => result("hello world", 3, 7));

  const res = await ai.generate({ messages: [{ role: "user", content: "hi" }] });

  expect(res.text).toBe("hello world");
  expect(res.finishReason).toBe("stop");
  expect(res.usage).toEqual({ inputTokens: 3, outputTokens: 7, totalTokens: 10 });
  expect(res.toolCalls).toEqual([]);
  expect(res.raw).toBeDefined();
});

test("generate: usage defaults missing token fields to 0", async () => {
  const ai = withModel(async () => ({
    content: [{ type: "text", text: "x" }],
    finishReason: { unified: "stop", raw: "stop" },
    usage: {
      inputTokens: { total: undefined, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
      outputTokens: { total: undefined, text: undefined, reasoning: undefined },
    },
    warnings: [],
  }));

  const res = await ai.generate({ messages: [{ role: "user", content: "hi" }] });
  expect(res.usage).toEqual({ inputTokens: 0, outputTokens: 0, totalTokens: 0 });
});

test("generate: schema -> parsed object", async () => {
  const ai = withModel(async () => result(JSON.stringify({ name: "Ada", age: 36 })));

  const schema = t.Object({ name: t.String(), age: t.Number() });
  const res = await ai.generate<{ name: string; age: number }>({
    messages: [{ role: "user", content: "who?" }],
    schema,
  });

  expect(res.object).toEqual({ name: "Ada", age: 36 });
});

test("generate: unparseable structured output -> SchemaValidationError", async () => {
  const ai = withModel(async () => result("not json at all"));

  const schema = t.Object({ name: t.String() });
  const promise = ai.generate({ messages: [{ role: "user", content: "who?" }], schema });
  expect(promise).rejects.toBeInstanceOf(SchemaValidationError);
});

test("generate: 429 provider error -> RateLimitedError", async () => {
  const ai = withModel(async () => {
    const err = new Error("rate limit exceeded") as Error & { statusCode: number };
    err.statusCode = 429;
    throw err;
  });

  const promise = ai.generate({ messages: [{ role: "user", content: "hi" }] });
  expect(promise).rejects.toBeInstanceOf(RateLimitedError);
});

test("generate: accepts inline { prompt } (normalized to a user message)", async () => {
  const seen: { prompt?: unknown } = {};
  const model = new MockLanguageModelV3({
    doGenerate: async (o) => {
      seen.prompt = o.prompt;
      return result("hi", 1, 1);
    },
  });
  const ai = createAI({ providers: { mock: () => model }, models: { default: "mock:default" } });

  await ai.generate({ prompt: "summarize this" });

  const prompt = seen.prompt as Array<{ role: string }>;
  expect(prompt.at(-1)!.role).toBe("user");
});

test("generate: model defaults to 'default' alias, provider gets modelId", async () => {
  let seenModelId: string | undefined;
  const model = new MockLanguageModelV3({
    modelId: "the-model",
    doGenerate: async () => result("ok", 1, 1),
  });
  const ai = createAI({
    providers: {
      mock: (id) => {
        seenModelId = id;
        return model;
      },
    },
    models: { default: "mock:the-model" },
  });

  await ai.generate({ messages: [{ role: "user", content: "hi" }] });
  expect(seenModelId).toBe("the-model");
});
