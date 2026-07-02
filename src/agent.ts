import { t } from "elysia";
import type { ModelMessage } from "ai";
import type { AI } from "./registry";
import type { CallOptions, GenerateInput, GenerateResult, ModelRef } from "./types";
import { runGenerate } from "./generate";
import { runStream, type StreamHandle } from "./stream";
import { buildToolSet, type Tool, type ToolContext } from "./tool";

/**
 * Declarative config for an agent. Passed to `ai.agent(cfg)`, or derived from a
 * subclass of {@link Agent} via `ai.use(Class)`.
 */
export type AgentConfig = {
  name: string;
  /** Model ref/alias; falls back to `models.default`. */
  model?: ModelRef;
  instructions?: string;
  /** Tools defined with `tool()`; bound to a `ToolContext` per call. */
  tools?: Tool[];
  /** TypeBox/Zod schema — presence switches the agent to structured output. */
  schema?: object;
  maxSteps?: number;
  temperature?: number;
  maxOutputTokens?: number;
};

/**
 * The bound, callable agent returned by `ai.agent(cfg)` / `ai.use(Class)`.
 * `stream`/`continue`/`startConversation` are declared here but land in later
 * phases (4 = streaming, 7 = memory); calling them now throws.
 */
export type AgentHandle = {
  readonly name: string;
  generate<T = string>(input: GenerateInput, opts?: CallOptions): Promise<GenerateResult<T>>;
  stream(input: GenerateInput, opts?: CallOptions): StreamHandle;
  continue(conversationId: string): AgentHandle;
  startConversation(meta?: Record<string, unknown>): AgentHandle;
};

/**
 * Class form for consumers who prefer declarations. Subclass, set `name`
 * (required) plus any of `model`/`instructions`, and override `tools()` /
 * `schema(t)` as needed. Bind with `ai.use(SubClass)`.
 */
export abstract class Agent {
  abstract name: string;
  model?: ModelRef;
  instructions?: string;
  maxSteps?: number;
  temperature?: number;
  maxOutputTokens?: number;

  tools(): Tool[] | undefined {
    return undefined;
  }
  schema(_tb: typeof t): object | undefined {
    return undefined;
  }
}

/** Normalize the input forms into SDK messages. System prompt is threaded
 * separately via `runGenerate`'s `system` (SDK `instructions`), not a message. 
 */
export const assembleMessages = (input: GenerateInput): ModelMessage[] => {
  const messages: ModelMessage[] = [];

  if (typeof input === "string") {
    messages.push({ role: "user", content: input });
  } else if ("prompt" in input) {
    messages.push({ role: "user", content: input.prompt });
  } else {
    messages.push(...input.messages);
  }
  return messages;
};

const notImplemented = (what: string): never => {
  throw new Error(`Agent.${what} is not implemented yet`);
};

/** Bind the agent's tools to the runtime context for one call. */
const toolsForCall = (cfg: AgentConfig, opts?: CallOptions) => {
  const ctx: ToolContext = {
    agent: { name: cfg.name },
    userId: opts?.context?.userId,
    request: opts?.context?.request,
    signal: opts?.signal,
  };
  return buildToolSet(cfg.tools, ctx);
};

/** Build a bound agent handle from a config. */
export const makeAgent = (ai: AI, cfg: AgentConfig): AgentHandle => ({
  name: cfg.name,

  generate<T = string>(input: GenerateInput, opts?: CallOptions): Promise<GenerateResult<T>> {
    return runGenerate<T>(ai, {
      model: opts?.model ?? cfg.model ?? "default",
      system: cfg.instructions,
      messages: assembleMessages(input),
      tools: toolsForCall(cfg, opts),
      schema: cfg.schema,
      opts: {
        temperature: opts?.temperature ?? cfg.temperature,
        maxOutputTokens: opts?.maxOutputTokens ?? cfg.maxOutputTokens,
        maxSteps: cfg.maxSteps,
        signal: opts?.signal,
      },
    });
  },

  stream(input: GenerateInput, opts?: CallOptions): StreamHandle {
    return runStream(ai, {
      model: opts?.model ?? cfg.model ?? "default",
      system: cfg.instructions,
      messages: assembleMessages(input),
      tools: toolsForCall(cfg, opts),
      opts: {
        temperature: opts?.temperature ?? cfg.temperature,
        maxOutputTokens: opts?.maxOutputTokens ?? cfg.maxOutputTokens,
        maxSteps: cfg.maxSteps,
        signal: opts?.signal,
      },
    });
  },
  continue(): AgentHandle {
    return notImplemented("continue()");
  },
  startConversation(): AgentHandle {
    return notImplemented("startConversation()");
  },
});

/** Derive a config from an `Agent` subclass instance and bind it. */
export const useAgent = (ai: AI, AgentClass: new () => Agent): AgentHandle => {
  const inst = new AgentClass();
  return makeAgent(ai, {
    name: inst.name,
    model: inst.model,
    instructions: inst.instructions,
    tools: inst.tools(),
    schema: inst.schema(t),
    maxSteps: inst.maxSteps,
    temperature: inst.temperature,
    maxOutputTokens: inst.maxOutputTokens,
  });
};
