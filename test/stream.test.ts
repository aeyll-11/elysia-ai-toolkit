import { expect, test } from "bun:test";
import { MockLanguageModelV3 } from "ai/test";
import type { LanguageModelV3StreamPart } from "@ai-sdk/provider";

import { createAI } from "../src/registry";

const parts = (deltas: string[], input = 3, output = 7): LanguageModelV3StreamPart[] => [
  { type: "stream-start", warnings: [] },
  { type: "text-start", id: "1" },
  ...deltas.map((delta) => ({ type: "text-delta" as const, id: "1", delta })),
  { type: "text-end", id: "1" },
  {
    type: "finish",
    finishReason: { unified: "stop", raw: "stop" },
    usage: {
      inputTokens: { total: input, noCache: input, cacheRead: undefined, cacheWrite: undefined },
      outputTokens: { total: output, text: output, reasoning: undefined },
    },
  },
];

const streamAI = (deltas: string[], seen?: { prompt?: unknown }) => {
  const model = new MockLanguageModelV3({
    doStream: async (opts) => {
      if (seen) seen.prompt = opts.prompt;
      return {
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(c) {
            for (const p of parts(deltas)) c.enqueue(p);
            c.close();
          },
        }),
      };
    },
  });
  return createAI({ providers: { mock: () => model }, models: { default: "mock:default" } });
};

test("stream: async iteration yields text deltas in order", async () => {
  const ai = streamAI(["Hel", "lo ", "world"]);
  const handle = ai.stream({ messages: [{ role: "user", content: "hi" }] });

  const chunks: string[] = [];
  for await (const delta of handle) chunks.push(delta);

  expect(chunks).toEqual(["Hel", "lo ", "world"]);
});

test("stream: .result aggregates full text + usage", async () => {
  const ai = streamAI(["a", "b", "c"]);
  const handle = ai.stream({ messages: [{ role: "user", content: "hi" }] });

  const res = await handle.result;
  expect(res.text).toBe("abc");
  expect(res.usage).toEqual({ inputTokens: 3, outputTokens: 7, totalTokens: 10 });
  expect(res.finishReason).toBe("stop");
});

test("stream: .then fires completion callback with GenerateResult", async () => {
  const ai = streamAI(["x", "y"]);
  const handle = ai.stream({ messages: [{ role: "user", content: "hi" }] });

  const got = await new Promise<string>((resolve) => {
    handle.then((r) => resolve(r.text));
  });
  expect(got).toBe("xy");
});

test("stream: .toResponse() is text/plain streaming the full body", async () => {
  const ai = streamAI(["one ", "two"]);
  const res = ai.stream({ messages: [{ role: "user", content: "hi" }] }).toResponse();

  expect(res).toBeInstanceOf(Response);
  expect(res.headers.get("content-type")).toContain("text/plain");
  expect(await res.text()).toBe("one two");
});

test("stream: .sse() frames deltas as event-stream data lines", async () => {
  const ai = streamAI(["A", "B"]);
  const res = ai.stream({ messages: [{ role: "user", content: "hi" }] }).sse();

  expect(res.headers.get("content-type")).toContain("text/event-stream");
  expect(await res.text()).toBe("data: A\n\ndata: B\n\n");
});

test("stream: .toDataStream() returns a Response (Vercel data-stream protocol)", () => {
  const ai = streamAI(["x"]);
  const res = ai.stream({ messages: [{ role: "user", content: "hi" }] }).toDataStream();
  expect(res).toBeInstanceOf(Response);
});

test("agent.stream: instructions reach the model, deltas stream", async () => {
  const seen: { prompt?: unknown } = {};
  const ai = streamAI(["hi ", "there"], seen);
  const agent = ai.agent({ name: "A", instructions: "Be terse." });

  const handle = agent.stream("hello");
  const chunks: string[] = [];
  for await (const d of handle) chunks.push(d);

  expect(chunks.join("")).toBe("hi there");
  const prompt = seen.prompt as Array<{ role: string }>;
  expect(prompt[0]!.role).toBe("system");
});
