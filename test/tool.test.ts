import { expect, test } from "bun:test";
import { t } from "elysia";
import { MockLanguageModelV3 } from "ai/test";
import type { LanguageModelV3GenerateResult } from "@ai-sdk/provider";

import { createAI } from "../src/registry";
import { tool, buildToolSet, type ToolContext } from "../src/tool";
import { ToolExecutionError } from "../src/errors";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
  agent: { name: "A" },
  ...over,
});

const runTool = (set: ReturnType<typeof buildToolSet>, name: string, args: unknown, opts: unknown = {}) => {
  const sdkTool = set![name] as { execute: (a: unknown, o: unknown) => unknown };
  return sdkTool.execute(args, opts);
};

test("tool: handle receives parsed args + ctx, returns result", async () => {
  let seenArgs: unknown;
  let seenAgent: string | undefined;
  const search = tool({
    name: "search",
    description: "search",
    schema: t.Object({ query: t.String() }),
    handle: (args, c) => {
      seenArgs = args;
      seenAgent = c.agent.name;
      return { hits: [args.query] };
    },
  });

  const set = buildToolSet([search], ctx());
  const result = await runTool(set, "search", { query: "abc" });

  expect(seenArgs).toEqual({ query: "abc" });
  expect(seenAgent).toBe("A");
  expect(result).toEqual({ hits: ["abc"] });
});

test("tool: ctx threads userId/request; signal comes from execution options", async () => {
  const req = new Request("http://localhost/");
  const signal = new AbortController().signal;
  let seen: ToolContext | undefined;

  const probe = tool({
    name: "probe",
    description: "probe",
    schema: t.Object({}),
    handle: (_args, c) => {
      seen = c;
      return "ok";
    },
  });

  const set = buildToolSet([probe], ctx({ userId: 42, request: req }));
  await runTool(set, "probe", {}, { abortSignal: signal });

  expect(seen!.userId).toBe(42);
  expect(seen!.request).toBe(req);
  expect(seen!.signal).toBe(signal);
});

test("tool: throw with failFast=false returns an error payload (model reacts)", async () => {
  const boom = tool({
    name: "boom",
    description: "boom",
    schema: t.Object({}),
    handle: () => {
      throw new Error("kaboom");
    },
  });

  const set = buildToolSet([boom], ctx());
  const result = (await runTool(set, "boom", {})) as { error: string };

  expect(result.error).toMatch(/kaboom|boom/i);
});

test("tool: throw with failFast=true throws ToolExecutionError", async () => {
  const boom = tool({
    name: "boom",
    description: "boom",
    schema: t.Object({}),
    failFast: true,
    handle: () => {
      throw new Error("kaboom");
    },
  });

  const set = buildToolSet([boom], ctx());
  expect(runTool(set, "boom", {})).rejects.toBeInstanceOf(ToolExecutionError);
});

test("buildToolSet: undefined / empty -> undefined (no tools)", () => {
  expect(buildToolSet(undefined, ctx())).toBeUndefined();
  expect(buildToolSet([], ctx())).toBeUndefined();
});

test("agent + tool: model calls tool, handle runs, loop continues to final text", async () => {
  let handled = false;
  let step = 0;
  const model = new MockLanguageModelV3({
    doGenerate: async (): Promise<LanguageModelV3GenerateResult> => {
      step++;
      if (step === 1) {
        return {
          content: [{ type: "tool-call", toolCallId: "c1", toolName: "ping", input: "{}" }],
          finishReason: { unified: "tool-calls", raw: "tool_calls" },
          usage,
          warnings: [],
        };
      }
      return {
        content: [{ type: "text", text: "done" }],
        finishReason: { unified: "stop", raw: "stop" },
        usage,
        warnings: [],
      };
    },
  });
  const ai = createAI({ providers: { mock: () => model }, models: { default: "mock:default" } });

  const ping = tool({
    name: "ping",
    description: "ping",
    schema: t.Object({}),
    handle: () => {
      handled = true;
      return "pong";
    },
  });

  const agent = ai.agent({ name: "A", tools: [ping], maxSteps: 5 });
  const res = await agent.generate("go");

  expect(handled).toBe(true);
  expect(res.text).toBe("done");
  expect(res.toolCalls.map((c) => c.toolName)).toContain("ping");
});
