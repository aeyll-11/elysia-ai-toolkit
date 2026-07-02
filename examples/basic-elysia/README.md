# basic-elysia

Minimal [Elysia](https://elysiajs.com) app using **elysia-ai-toolkit**, with a
small web UI driven by a type-safe [Eden Treaty](https://elysiajs.com/eden/overview.html)
client — inline generation, structured output, and streaming.

## Run

```bash
bun install
cp .env.example .env          # then put your real key in .env
bun run dev                   # builds the client, starts http://localhost:3000
```

Open <http://localhost:3000> for the UI, or hit the API directly.

## Layout

| File | Role |
|------|------|
| `index.ts` | Elysia server: registry, an agent + tool, API routes, serves the UI. Exports `App` type. |
| `client.ts` | Browser client using `treaty<App>(...)` — bundled to `public/client.js`. |
| `public/index.html` | The UI. Loads `/client.js`. |

The client imports **only the `App` type** from the server (`import type { App }`),
so the server's routes, request bodies, and response shapes flow into the browser
with no code generation. Rebuild it with `bun run build:client`.

## Routes

| Method + path | What it does |
|---------------|--------------|
| `GET /` | The web UI. |
| `POST /ask` | Inline `ai.generate({ prompt })` → full result. |
| `POST /grade` | Structured output — validated `{ score, feedback }`. |
| `POST /chat` | `agent.stream(...)` re-yielded as an async generator; Eden consumes it with `for await`. |

```bash
curl -s localhost:3000/ask   -H 'content-type: text/plain' -d 'Say hi in 3 words'
curl -s localhost:3000/grade -H 'content-type: text/plain' -d 'The quick brown fox.'
curl -N localhost:3000/chat  -H 'content-type: text/plain' -d 'What time is it?'
```

## Passing the API key

The provider is configured with `createOpenAI({ apiKey: process.env.OPENAI_API_KEY })`;
`bun run` auto-loads `.env`. To use a different provider or an explicit key:

```ts
import { createOpenAI } from "@ai-sdk/openai";
const openai = createOpenAI({ apiKey: process.env.MY_KEY /*, baseURL: "…" */ });
createAI({ providers: { openai }, models: { default: "openai:gpt-4o-mini" } });
```

The provider **key** in `providers` (`openai`) must match the prefix in the model
refs (`openai:gpt-4o-mini`).

## Notes

- The provider (`@ai-sdk/openai`) is installed here and passed into `createAI`;
  the toolkit never imports a provider package itself.
- Streaming routes use an async generator (`async function* () { yield … }`) so
  the Eden client can iterate them; the toolkit's `StreamHandle` is the source.
