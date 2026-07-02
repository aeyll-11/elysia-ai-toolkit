import {
  streamText,
  isStepCount,
  toTextStream,
  createTextStreamResponse,
  toUIMessageStream,
  createUIMessageStreamResponse,
  type LanguageModel,
  type ModelMessage,
  type ToolSet,
} from "ai";
import type { AI } from "./registry";
import type { GenerateResult } from "./types";
import { mapUsage, mapStep, mapToolCalls } from "./generate";
import { normalizeProviderError } from "./errors";

export type StreamRequest = {
  /** A model ref/alias, resolved via `ai.resolveModel`. */
  model: string;
  /** System prompt — SDK `instructions` option, not a message. */
  system?: string;
  messages: ModelMessage[];
  tools?: ToolSet;
  opts?: {
    temperature?: number;
    maxOutputTokens?: number;
    maxSteps?: number;
    signal?: AbortSignal;
  };
};

/**
 * A live streaming handle over the SDK's `streamText`. Consume the bytes via
 * exactly one of `for await`, `.toResponse()`, `.sse()`, or `.toDataStream()`
 * (a stream is single-consumer); `.result` / `.then` give the aggregate once
 * the stream drains, and can be combined with any byte consumer.
 */
export type StreamHandle = {
  [Symbol.asyncIterator](): AsyncIterator<string>;
  /** Elysia-ready `text/plain` streaming body (plain text deltas). */
  toResponse(): Response;
  /** Same deltas framed as `text/event-stream` (`data: <delta>\n\n`). */
  sse(): Response;
  /** Vercel AI data-stream protocol (tool-call events included) for `useChat`. */
  toDataStream(): Response;
  /** Register a completion callback; also makes the handle awaitable → `GenerateResult`. */
  then(onFulfilled: (r: GenerateResult) => unknown): StreamHandle;
  /** Resolves with the aggregated result after the stream drains. */
  readonly result: Promise<GenerateResult>;
};

const sseResponse = (textStream: AsyncIterable<string>): Response => {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const delta of textStream) {
          controller.enqueue(encoder.encode(`data: ${delta}\n\n`));
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });
  return new Response(body, {
    headers: { "content-type": "text/event-stream; charset=utf-8" },
  });
};

/** Core streaming engine — mirrors `runGenerate`, backed by `streamText`. */
export const runStream = (ai: AI, req: StreamRequest): StreamHandle => {
  const model: LanguageModel = ai.resolveModel(req.model);
  const defaults = ai.config.defaults ?? {};
  const opts = req.opts ?? {};

  const hasTools = req.tools && Object.keys(req.tools).length > 0;
  const maxSteps = opts.maxSteps ?? defaults.maxSteps ?? (hasTools ? 8 : 1);

  const stream = streamText({
    model,
    instructions: req.system,
    messages: req.messages,
    temperature: opts.temperature ?? defaults.temperature,
    maxOutputTokens: opts.maxOutputTokens ?? defaults.maxOutputTokens,
    abortSignal: opts.signal,
    tools: req.tools,
    stopWhen: isStepCount(maxSteps),
  });

  const result: Promise<GenerateResult> = (async () => {
    try {
      const [text, usage, finishReason, steps, toolCalls, toolResults] = await Promise.all([
        stream.text,
        stream.usage,
        stream.finishReason,
        stream.steps,
        stream.toolCalls,
        stream.toolResults,
      ]);

      return {
        text,
        usage: mapUsage(usage),
        steps: steps.map(mapStep),
        toolCalls: mapToolCalls(toolCalls, toolResults),
        finishReason,
        raw: stream,
      };
    } catch (err) {
      throw normalizeProviderError(err);
    }
  })();
  // Avoid an unhandled rejection if the caller only consumes the byte stream.
  result.catch(() => { });

  const handle: StreamHandle = {
    [Symbol.asyncIterator]() {
      return stream.textStream[Symbol.asyncIterator]();
    },
    toResponse() {
      return createTextStreamResponse({ stream: toTextStream({ stream: stream.stream }) });
    },
    sse() {
      return sseResponse(stream.textStream);
    },
    toDataStream() {
      return createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: stream.stream }) });
    },
    then(onFulfilled) {
      result.then(onFulfilled);
      return handle;
    },
    get result() {
      return result;
    },
  };
  return handle;
};
