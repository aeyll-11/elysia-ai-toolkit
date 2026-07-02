import { Elysia } from "elysia";

/**
 * Build the named Elysia plugin that decorates context with the `ai` registry.
 * Named (`elysia-ai-toolkit`) so repeated `.use()` dedupes. `as` renames the
 * decorator key when `ai` would collide with an existing decoration.
 *
 * Generic over the registry type `A` (rather than importing `AI`) so callers
 * pass the locally-inferred registry object — importing `AI` here would make
 * `createAI`'s return type circularly reference itself.
 *
 * The `const As` generic pins the key to a string literal so downstream route
 * context types `ctx[As]` as the concrete registry (not `A | undefined`).
 */
export const makePlugin = <A, const As extends string = "ai">(ai: A, opts?: { as?: As }) => {
  const key = (opts?.as ?? "ai") as As;
  return new Elysia({ name: "elysia-ai-toolkit" }).decorate(key, ai);
};
