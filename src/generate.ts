import {
  generateText,
  jsonSchema,
  isStepCount,
  Output,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  type LanguageModel,
  type ModelMessage,
  type ToolSet,
} from "ai";
import type { AI } from "./registry";
import type { GenerateResult, UsageInfo, StepInfo, ToolCallInfo } from "./types";
import { toJSONSchema } from "./schema";
import { validateOutput } from "./structured";
import { normalizeProviderError, SchemaValidationError } from "./errors";

export type GenerateRequest = {
  /** A model ref/alias, resolved via `ai.resolveModel`. */
  model: string;
  /** System prompt — passed to the SDK's `instructions` option, not as a message. */
  system?: string;
  messages: ModelMessage[];
  tools?: ToolSet;
  /** TypeBox (`t.*`) or Zod schema — presence switches to structured output. */
  schema?: object;
  opts?: {
    temperature?: number;
    maxOutputTokens?: number;
    maxSteps?: number;
    signal?: AbortSignal;
  };
};

export const mapUsage = (u: {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}): UsageInfo => ({
  inputTokens: u.inputTokens ?? 0,
  outputTokens: u.outputTokens ?? 0,
  totalTokens: u.totalTokens ?? (u.inputTokens ?? 0) + (u.outputTokens ?? 0),
});

export const mapToolCalls = (
  calls: ReadonlyArray<{ toolCallId?: string; toolName: string; input?: unknown }>,
  results: ReadonlyArray<{ toolCallId?: string; output?: unknown }> = [],
): ToolCallInfo[] => {
  const byId = new Map(results.map((r) => [r.toolCallId, r.output]));
  return calls.map((c) => ({
    toolName: c.toolName,
    args: c.input,
    result: c.toolCallId !== undefined ? byId.get(c.toolCallId) : undefined,
  }));
};

export const mapStep = (s: {
  text?: string;
  usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
  toolCalls?: ReadonlyArray<{ toolCallId?: string; toolName: string; input?: unknown }>;
  toolResults?: ReadonlyArray<{ toolCallId?: string; output?: unknown }>;
}): StepInfo => ({
  text: s.text,
  usage: s.usage ? mapUsage(s.usage) : undefined,
  toolCalls: mapToolCalls(s.toolCalls ?? [], s.toolResults ?? []),
});

/**
 * Core generation engine. Runs a single text/tool-loop generation, or a
 * structured (schema) generation, and normalizes the SDK result into a
 * `GenerateResult`. Provider/network errors are wrapped via
 * `normalizeProviderError`; structured-output validation failures become
 * `SchemaValidationError`.
 *
 * Uses `generateText` for both paths — `generateObject` is deprecated in `ai`
 * v7 in favor of `generateText` with an `output` specification.
 */
export const runGenerate = async <T = string>(
  ai: AI,
  req: GenerateRequest,
): Promise<GenerateResult<T>> => {
  const model: LanguageModel = ai.resolveModel(req.model);
  const defaults = ai.config.defaults ?? {};
  const opts = req.opts ?? {};

  const hasTools = req.tools && Object.keys(req.tools).length > 0;
  const maxSteps = opts.maxSteps ?? defaults.maxSteps ?? (hasTools ? 8 : 1);

  const common = {
    model,
    instructions: req.system,
    messages: req.messages,
    temperature: opts.temperature ?? defaults.temperature,
    maxOutputTokens: opts.maxOutputTokens ?? defaults.maxOutputTokens,
    abortSignal: opts.signal,
    tools: req.tools,
    stopWhen: isStepCount(maxSteps),
  };

  try {
    if (req.schema) {
      const res = await generateText({
        ...common,
        output: Output.object({
          schema: jsonSchema(toJSONSchema(req.schema) as Record<string, unknown>),
        }),
      });

      return {
        text: res.text,
        object: validateOutput<T>(req.schema, res.output),
        usage: mapUsage(res.usage),
        steps: res.steps.map(mapStep),
        toolCalls: mapToolCalls(res.toolCalls, res.toolResults),
        finishReason: res.finishReason,
        raw: res,
      };
    }

    const res = await generateText(common);

    return {
      text: res.text,
      usage: mapUsage(res.usage),
      steps: res.steps.map(mapStep),
      toolCalls: mapToolCalls(res.toolCalls, res.toolResults),
      finishReason: res.finishReason,
      raw: res,
    } as GenerateResult<T>;
  } catch (err) {
    if (NoObjectGeneratedError.isInstance(err)) {
      throw new SchemaValidationError("structured output failed to parse/validate", {
        cause: err,
        raw: err.text,
      });
    }

    if (NoOutputGeneratedError.isInstance(err)) {
      throw new SchemaValidationError("structured output failed to parse/validate", {
        cause: err,
      });
    }

    throw normalizeProviderError(err);
  }
};
