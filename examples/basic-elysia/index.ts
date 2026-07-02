import { Elysia, t } from "elysia";
import { createAI, tool } from "elysia-ai-toolkit";
import { createOpenAI } from "@ai-sdk/openai";

const openai = createOpenAI({ apiKey: process.env.OPENAI_API_KEY ?? "" });

const ai = createAI({
  providers: { openai },
  models: { default: "openai:gpt-4o-mini" },
  defaults: { maxOutputTokens: 1024 },
});

const RESONATORS: Record<string, { element: string; weapon: string; role: string }> = {
  cartethyia: { element: "Aero", weapon: "Sword", role: "Main DPS" },
  jiyan: { element: "Aero", weapon: "Broadblade", role: "Main DPS" },
  yinlin: { element: "Electro", weapon: "Rectifier", role: "Sub-DPS" },
  changli: { element: "Fusion", weapon: "Sword", role: "Main DPS" },
  verina: { element: "Spectro", weapon: "Rectifier", role: "Healer" },
};

const resonatorInfo = tool({
  name: "resonatorInfo",
  description: "Look up a Wuthering Waves Resonator's element, weapon and role by name.",
  schema: t.Object({ name: t.String({ description: "Resonator name, e.g. Jiyan" }) }),
  handle: ({ name }) => RESONATORS[name.trim().toLowerCase()] ?? { error: "Unknown Resonator." },
});

const cartethyia = ai.agent({
  name: "Cartethyia",
  instructions:
    "You are Cartethyia, an Aero sword Resonator from Rinascita in Wuthering Waves. " +
    "Speak like a resolute knight, formal yet warm, and answer concisely. " +
    "Use the resonatorInfo tool when asked about a Resonator.",
  tools: [resonatorInfo],
});

const app = new Elysia()
  .use(ai.plugin())
  .get("/", () => Bun.file("public/index.html"))
  .get("/client.js", () => Bun.file("public/client.js"))

  .post("/ask", async ({ ai, body }) => (await ai.generate({ prompt: body })).text, {
    body: t.String(),
  })

  .post("/lookup", async ({ body }) => (await cartethyia.generate(body)).text, {
    body: t.String(),
  })

  .post(
    "/chat",
    async function* ({ body }) {
      for await (const delta of cartethyia.stream(body)) yield delta;
    },
    { body: t.String() },
  )

  .listen(3000);

export type App = typeof app;

console.log("▶  http://localhost:3000  —  Rover, the Black Shores await.");
