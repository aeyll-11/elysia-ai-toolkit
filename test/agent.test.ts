import { expect, test } from "bun:test";
import { MockLanguageModelV3 } from "ai/test";
import type { LanguageModelV3GenerateResult, LanguageModelV3CallOptions } from "@ai-sdk/provider";
import { t } from "elysia";

import { createAI, type AIConfig } from "../src/registry";
import { Agent } from "../src/agent";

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

/** Build an AI whose single mock model records the last call options. */
const withSpy = (
  gen: () => Promise<LanguageModelV3GenerateResult> = async () => result("ok"),
  extra?: Partial<AIConfig>,
) => {
  const seen: { opts?: LanguageModelV3CallOptions } = {};
  const model = new MockLanguageModelV3({
    doGenerate: async (opts) => {
      seen.opts = opts;
      return gen();
    },
  });
  const ai = createAI({
    providers: { mock: () => model },
    models: { default: "mock:default", smart: "mock:smart" },
    ...extra,
  });
  return { ai, seen };
};

test("agent.generate: instructions -> system message, string input -> user message", async () => {
  const { ai, seen } = withSpy();
  const agent = ai.agent({ name: "A", instructions: "You are helpful." });

  await agent.generate("hello");

  const prompt = seen.opts!.prompt;
  expect(prompt[0]!.role).toBe("system");
  expect(prompt[0]!.content).toBe("You are helpful.");
  expect(prompt[1]!.role).toBe("user");
});

test("agent.generate: no instructions -> no system message", async () => {
  const { ai, seen } = withSpy();
  const agent = ai.agent({ name: "A" });

  await agent.generate("hey");

  const prompt = seen.opts!.prompt;
  expect(prompt.map((m) => m.role)).toEqual(["user"]);
});

test("agent.generate: { prompt } input form", async () => {
  const { ai, seen } = withSpy();
  const agent = ai.agent({ name: "A" });

  await agent.generate({ prompt: "via prompt key" });

  const last = seen.opts!.prompt.at(-1)!;
  expect(last.role).toBe("user");
});

test("agent.generate: { messages } input form passes through", async () => {
  const { ai, seen } = withSpy();
  const agent = ai.agent({ name: "A", instructions: "sys" });

  await agent.generate({
    messages: [
      { role: "user", content: "one" },
      { role: "assistant", content: "two" },
      { role: "user", content: "three" },
    ],
  });

  // system (from instructions) + 3 provided messages
  expect(seen.opts!.prompt.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
});

test("agent.generate: per-call model override beats agent model", async () => {
  const seenIds: string[] = [];
  const ai = createAI({
    providers: { mock: (id) => new MockLanguageModelV3({ modelId: id, doGenerate: async () => { seenIds.push(id); return result("ok", 1, 1); } }) },
    models: { default: "mock:def", agentModel: "mock:agent-m", callModel: "mock:call-m" },
  });
  const agent = ai.agent({ name: "A", model: "agentModel" });

  await agent.generate("x", { model: "callModel" });

  expect(seenIds).toContain("call-m");
  expect(seenIds).not.toContain("agent-m");
});

test("agent.generate: temperature merges registry < agent < call", async () => {
  // registry default 0.1, agent 0.5 -> agent wins when no call override
  const a = withSpy(async () => result("ok"), { defaults: { temperature: 0.1 } });
  const agentA = a.ai.agent({ name: "A", temperature: 0.5 });
  await agentA.generate("x");
  expect(a.seen.opts!.temperature).toBe(0.5);

  // call override beats agent
  const b = withSpy(async () => result("ok"), { defaults: { temperature: 0.1 } });
  const agentB = b.ai.agent({ name: "A", temperature: 0.5 });
  await agentB.generate("x", { temperature: 0.9 });
  expect(b.seen.opts!.temperature).toBe(0.9);

  // registry default when neither set
  const c = withSpy(async () => result("ok"), { defaults: { temperature: 0.1 } });
  const agentC = c.ai.agent({ name: "A" });
  await agentC.generate("x");
  expect(c.seen.opts!.temperature).toBe(0.1);
});

test("agent.generate: schema -> parsed object", async () => {
  const { ai } = withSpy(async () => result(JSON.stringify({ score: 9 })));
  const agent = ai.agent({ name: "A", schema: t.Object({ score: t.Number() }) });

  const res = await agent.generate<{ score: number }>("rate it");
  expect(res.object).toEqual({ score: 9 });
});

test("ai.use(class): class form produces a working agent", async () => {
  const { ai, seen } = withSpy();

  class Coach extends Agent {
    name = "Coach";
    override instructions = "You are a coach.";
    override model = "smart";
  }

  const coach = ai.use(Coach);
  expect(coach.name).toBe("Coach");

  await coach.generate("help");
  expect(seen.opts!.prompt[0]!.content).toBe("You are a coach.");
});

test("ai.use(class): schema(t) override routes to structured output", async () => {
  const { ai } = withSpy(async () => result(JSON.stringify({ n: 5 })));

  class Picker extends Agent {
    name = "Picker";
    override schema(tb: typeof t) {
      return tb.Object({ n: tb.Number() });
    }
  }

  const res = await ai.use(Picker).generate<{ n: number }>("pick");
  expect(res.object).toEqual({ n: 5 });
});

test("agent.stream: returns a StreamHandle (implemented in Phase 4)", () => {
  const { ai } = withSpy();
  const agent = ai.agent({ name: "A" });
  const handle = agent.stream("x");
  expect(typeof handle.toResponse).toBe("function");
  expect(typeof handle[Symbol.asyncIterator]).toBe("function");
});

test("agent.continue / startConversation: throw not-implemented (deferred to Phase 7)", () => {
  const { ai } = withSpy();
  const agent = ai.agent({ name: "A" });
  expect(() => agent.continue("id")).toThrow(/not implemented/i);
  expect(() => agent.startConversation()).toThrow(/not implemented/i);
});
