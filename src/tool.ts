import { tool as sdkTool, jsonSchema, type ToolSet } from "ai";
import type { Static, TSchema } from "@sinclair/typebox";
import { toJSONSchema } from "./schema";
import { ToolExecutionError } from "./errors";

/**
 * Execution context handed to a tool's `handle`. `userId`/`request` are present
 * when the agent runs inside an Elysia request (threaded from the call context);
 * `undefined` otherwise (e.g. a cron job). `signal` comes from the SDK tool loop.
 */
export type ToolContext = {
  userId?: number;
  request?: Request;
  signal?: AbortSignal;
  agent: { name: string };
};

/**
 * A tool definition. `schema` (TypeBox `t.*`, or Zod) becomes the SDK tool's
 * `inputSchema`; `handle`'s return value is serialized back to the model.
 */
export type ToolDef<S extends TSchema = TSchema> = {
  name: string;
  description: string;
  schema: S;
  handle: (args: Static<S>, ctx: ToolContext) => unknown | Promise<unknown>;
  failFast?: boolean;
};

/** The toolkit's tool wrapper (schema-agnostic once built). */
export type Tool = {
  name: string;
  description: string;
  schema: object;
  handle: (args: never, ctx: ToolContext) => unknown | Promise<unknown>;
  failFast: boolean;
};

/** Define a tool. Thin wrapper — conversion to the SDK shape happens per-call in
 * {@link buildToolSet}, once the runtime `ToolContext` is known. */
export const tool = <S extends TSchema>(def: ToolDef<S>): Tool => ({
  name: def.name,
  description: def.description,
  schema: def.schema,
  handle: def.handle as Tool["handle"],
  failFast: def.failFast ?? false,
});

/**
 * Bind a list of tools to a runtime `ToolContext`, producing the SDK `ToolSet`
 * that `generateText`/`streamText` consume. Returns `undefined` when there are
 * no tools (so the SDK stays in single-step mode).
 *
 * Error policy: a `handle` throw is wrapped as {@link ToolExecutionError}. With
 * `failFast` it propagates (aborts the call); otherwise it's returned as an
 * error payload so the model can react and the loop continues.
 */
export const buildToolSet = (
  tools: Tool[] | undefined,
  ctx: ToolContext,
): ToolSet | undefined => {
  if (!tools || tools.length === 0) return undefined;

  const set: ToolSet = {};
  for (const tool of tools) {
    set[tool.name] = sdkTool({
      description: tool.description,
      inputSchema: jsonSchema(toJSONSchema(tool.schema) as Record<string, unknown>),
      execute: async (args: unknown, opts?: { abortSignal?: AbortSignal }) => {
        try {
          return await tool.handle(args as never, {
            ...ctx,
            signal: opts?.abortSignal ?? ctx.signal,
          });
        } catch (err) {
          const wrapped = new ToolExecutionError(`tool "${tool.name}" failed`, {
            cause: err,
            toolName: tool.name,
          });
          if (tool.failFast) throw wrapped;
          return { error: err instanceof Error ? err.message : String(err) };
        }
      },
    });
  }
  return set;
};
