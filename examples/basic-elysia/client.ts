import { treaty } from "@elysiajs/eden";
import type { App } from "./index";

const api = treaty<App>(location.host);

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const out = (id: string, text: string) => ($(id).textContent = text);

$<HTMLButtonElement>("askBtn").onclick = async () => {
  out("askOut", "…");
  const { data, error } = await api.ask.post($<HTMLTextAreaElement>("askIn").value);
  out("askOut", error ? `error: ${error.status}` : String(data));
};

$<HTMLButtonElement>("lookupBtn").onclick = async () => {
  out("lookupOut", "…");
  const { data, error } = await api.lookup.post($<HTMLTextAreaElement>("lookupIn").value);
  out("lookupOut", error ? `error: ${error.status}` : String(data));
};

$<HTMLButtonElement>("chatBtn").onclick = async () => {
  out("chatOut", "");
  const { data, error } = await api.chat.post($<HTMLTextAreaElement>("chatIn").value);
  if (error) return out("chatOut", `error: ${error.status}`);
  for await (const delta of data) $("chatOut").textContent += delta;
};
