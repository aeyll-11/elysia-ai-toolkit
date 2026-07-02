import type { ModelMessage } from "ai";

/**
 * A model reference: either `"<providerKey>:<modelId>"` (e.g. `"openai:gpt-4o"`)
 * or an alias key registered in `config.models` (e.g. `"default"`, `"fast"`).
 */
export type ModelRef = string;

export type UsageInfo = {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
};

export type ToolCallInfo = {
  toolName: string;
  args: unknown;
  result?: unknown;
  error?: string;
};

/** One step of the tool-loop (a single model round-trip). */
export type StepInfo = {
  text?: string;
  toolCalls: ToolCallInfo[];
  usage?: UsageInfo;
};

export type GenerateResult<T = string> = {
  text: string;
  /** Present only for schema (structured-output) calls. */
  object?: T;
  usage: UsageInfo;
  steps: StepInfo[];
  toolCalls: ToolCallInfo[];
  finishReason: string;
  /** Present when the call is bound to a conversation/memory store. */
  conversationId?: string;
  /** Underlying `ai` SDK result — escape hatch for anything not mapped above. */
  raw: unknown;
};

/**
 * A stored/round-trippable chat message. Aliased to the Vercel `ModelMessage`
 * shape so tool calls and multi-part content round-trip losslessly.
 */
export type StoredMessage = ModelMessage;

export type CallOptions = {
  model?: ModelRef;
  temperature?: number;
  maxOutputTokens?: number;
  maxSteps?: number;
  signal?: AbortSignal;
  /** Threaded into tool `handle` as `ctx.userId` / `ctx.request` (e.g. from an Elysia route). */
  context?: { userId?: number; request?: Request };
};

/** Accepted input forms for a generate/agent call. */
export type GenerateInput =
  | string
  | { prompt: string }
  | { messages: StoredMessage[] };
