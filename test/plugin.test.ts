import { expect, test } from "bun:test";
import { Elysia } from "elysia";
import { MockLanguageModelV3 } from "ai/test";

import { createAI } from "../src/registry";

const mkAI = () =>
  createAI({
    providers: { mock: () => new MockLanguageModelV3({}) },
    models: { default: "mock:default" },
  });

test("plugin: route context is decorated with `ai`", async () => {
  const ai = mkAI();
  const app = new Elysia().use(ai.plugin()).get("/", ({ ai }) => (ai ? "yes" : "no"));

  const res = await app.handle(new Request("http://localhost/"));
  expect(await res.text()).toBe("yes");
});

test("plugin: `as` renames the decorator key", async () => {
  const ai = mkAI();
  const app = new Elysia()
    .use(ai.plugin({ as: "llm" }))
    .get("/", ({ llm }) => (llm ? "yes" : "no"));

  const res = await app.handle(new Request("http://localhost/"));
  expect(await res.text()).toBe("yes");
});

test("plugin: repeated .use() dedupes (named plugin) and still resolves", async () => {
  const ai = mkAI();
  const plugin = ai.plugin();
  const app = new Elysia()
    .use(plugin)
    .use(plugin)
    .get("/", ({ ai }) => (ai ? "yes" : "no"));

  const res = await app.handle(new Request("http://localhost/"));
  expect(await res.text()).toBe("yes");
});
