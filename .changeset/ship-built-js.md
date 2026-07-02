---
"elysia-ai-toolkit": patch
---

Ship compiled JS + type declarations. Package now builds to `dist/` (JS via bun, `.d.ts` via tsc) and points `main`/`module`/`types`/`exports` at the built output instead of raw `src/*.ts`. Fixes parse errors in bundlers that treat `node_modules` as plain JS (Rollup/Nitro/Webpack) — e.g. `export { type AI }` no longer reaches the consumer's build.
