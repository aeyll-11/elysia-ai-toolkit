import { Elysia, t } from "elysia";
import type { LanguageModel, ModelMessage } from "ai";
import type { GenerateResult, ModelRef } from "./types";
import { ModelDefaultNotConfiguredError, ProviderNotConfiguredError } from "./errors";
import { runGenerate, type GenerateRequest } from "./generate";
import { runStream, type StreamRequest, type StreamHandle } from "./stream";
import { makeAgent, useAgent, Agent, type AgentConfig, type AgentHandle } from "./agent";

type ProviderFactory = (modelId: string) => LanguageModel;

/** Inline calls accept either `messages` or a shorthand `prompt`. */
type WithPrompt<R> = Omit<R, "model" | "messages"> & {
  model?: ModelRef;
  messages?: ModelMessage[];
  prompt?: string;
};

/** Normalize the inline `{ messages | prompt }` shorthand into a message list. */
const toMessages = (req: { messages?: ModelMessage[]; prompt?: string }): ModelMessage[] => {
  if (req.messages) return req.messages;
  if (req.prompt !== undefined) return [{ role: "user", content: req.prompt }];
  throw new Error("generate/stream requires either `messages` or `prompt`");
};

export type AIConfig = {
  providers: Record<string, ProviderFactory>;
  models: Record<string, ModelRef> & { default: ModelRef };
  defaults?: {
    maxOutputTokens?: number;
    temperature?: number;
    maxSteps?: number;
  };
};

export type AI = ReturnType<typeof createAI>;

export const createAI = (config: AIConfig) => {
  if (!config.models.default) {
    throw new ModelDefaultNotConfiguredError("createAI: config.models.default is required");
  }

  const resolveModel = (ref: ModelRef, seen: string[] = []): LanguageModel => {
    const alias = config.models[ref];
    if (alias !== undefined) {
      if (seen.includes(ref)) {
        throw new ModelDefaultNotConfiguredError(`createAI: alias cycle: ${[...seen, ref].join(" -> ")}`);
      }
      return resolveModel(alias, [...seen, ref]);
    }

    const idx = ref.indexOf(":");
    if (idx === -1) {
      throw new ModelDefaultNotConfiguredError(`createAI: bad model ref "${ref}" (expected "provider:model" or alias)`);
    }
    const provider = ref.slice(0, idx);
    const modelId = ref.slice(idx + 1);

    const factory = config.providers[provider];
    if (!factory) {
      throw new ProviderNotConfiguredError(`createAI: unknown provider "${provider}" in ref "${ref}"`);
    }
    return factory(modelId);
  };

  for (const alias of Object.keys(config.models)) {
    resolveModel(alias);
  }

  const ai = {
    config,
    resolveModel,

    plugin<const As extends string = "ai">(opts?: { as?: As }) {
      const key = (opts?.as ?? "ai") as As;
      return new Elysia({ name: "elysia-ai-toolkit" }).decorate(key, ai);
    },

    generate<T = string>(req: WithPrompt<GenerateRequest>): Promise<GenerateResult<T>> {
      return runGenerate<T>(ai, { ...req, model: req.model ?? "default", messages: toMessages(req) });
    },

    /** Inline (agent-less) streaming — same engine, no agent needed. */
    stream(req: WithPrompt<StreamRequest>): StreamHandle {
      return runStream(ai, { ...req, model: req.model ?? "default", messages: toMessages(req) });
    },

    /** Define a bound agent from a config object (factory form). */
    agent(cfg: AgentConfig): AgentHandle {
      return makeAgent(ai, cfg);
    },

    /** Bind an `Agent` subclass (class form). */
    use(AgentClass: new () => Agent): AgentHandle {
      return useAgent(ai, AgentClass);
    },
  };

  return ai;
};
