// Pedido por WhatsApp com IA: a conversa com a Claude API e as duas ferramentas (buscar produto, montar sacola).
// A IA nunca recebe o telefone: trabalha só com o número da conversa. Preço e produto vêm sempre do banco.
import { db } from "./asaas.ts";
import { type ChatRow, cleanReply, toApiMessages } from "./assistant-core.ts";
import {
  type Draft, draftText, type FoundProduct, ORDER_TOOLS, orderSystemPrompt, type OrderToolCall, parseOrderToolCall, productsText,
  SIM_HELP, simulatedItems, WA_FALLBACK,
} from "./whatsapp-order-core.ts";

const KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const MODEL = Deno.env.get("ASSISTANT_AI_MODEL") || "claude-haiku-5-5";
const EFFORT = Deno.env.get("ASSISTANT_AI_EFFORT") || "low";
const BRAND = Deno.env.get("BRAND_NAME") || "aplicativo";
const MAX_STEPS = 6;
const TIMEOUT_MS = 45_000;

export type OrderContext = { chatId: string; city: string; firstName: string | null; history: ChatRow[]; appUrl: string };
export type OrderResult = { reply: string; model: string; input_tokens: number; output_tokens: number };

type Block = { type: string; [k: string]: unknown };
type ApiResponse = { content?: Block[]; stop_reason?: string; model?: string; usage?: { input_tokens?: number; output_tokens?: number } };

const search = (chatId: string, words: string[]) => db.rpc<FoundProduct[]>("wa_search", { p_chat: chatId, p_words: words });
const makeDraft = (chatId: string, store: string, items: { product_id: string; quantity: number }[]) =>
  db.rpc<Draft>("wa_make_draft", { p_chat: chatId, p_store: store, p_items: items });

async function runTool(call: OrderToolCall, ctx: OrderContext): Promise<{ text: string; summary?: string; isError?: boolean }> {
  if (call.name === "buscar_produtos") return { text: productsText(await search(ctx.chatId, call.palavras)) };
  const d = await makeDraft(ctx.chatId, call.loja_id, call.itens);
  if (d.error || !d.draft) return { text: d.error ?? "Não deu para montar a sacola.", isError: true };
  const summary = draftText(d, ctx.appUrl);
  return { summary, text: `Sacola montada. Este resumo, com o link, será enviado ao cliente logo depois da sua resposta:\n${summary}` };
}

async function callClaude(system: string, messages: unknown[]): Promise<ApiResponse> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "x-api-key": KEY, "anthropic-version": "2026-10-21", "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: 4000, system, tools: ORDER_TOOLS, messages, output_config: { effort: EFFORT } }),
  });
  if (!res.ok) {
    // o corpo do erro pode repetir a conversa: no registro vai só o código
    console.error(`Claude API respondeu ${res.status} (whatsapp-pedido)`);
    throw new Error(`Claude API ${res.status}`);
  }
  return await res.json() as ApiResponse;
}

/** Responde à última mensagem. O resumo da sacola e o link são montados aqui, nunca pela IA. */
export async function answerOrder(ctx: OrderContext, now = new Date()): Promise<OrderResult> {
  const system = orderSystemPrompt({ brand: BRAND, city: ctx.city, firstName: ctx.firstName, now });
  const messages: unknown[] = toApiMessages(ctx.history);
  let input = 0, output = 0, model = MODEL, summary: string | undefined;
  const done = (text: string): OrderResult => ({ reply: [text, summary].filter(Boolean).join("\n\n"), model, input_tokens: input, output_tokens: output });

  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await callClaude(system, messages);
    input += res.usage?.input_tokens ?? 0;
    output += res.usage?.output_tokens ?? 0;
    model = res.model ?? model;
    const content = res.content ?? [];
    const text = content.filter((b) => b.type === "text").map((b) => String(b.text ?? "")).join("\n").trim();

    if (res.stop_reason === "tool_use") {
      const results = [];
      for (const b of content) {
        if (b.type !== "tool_use") continue;
        let out: { text: string; summary?: string; isError?: boolean };
        try {
          const parsed = parseOrderToolCall(String(b.name), b.input);
          out = "error" in parsed ? { text: parsed.error, isError: true } : await runTool(parsed, ctx);
        } catch (e) {
          console.error(`whatsapp-pedido: ferramenta ${String(b.name)} falhou: ${e instanceof Error ? e.message.slice(0, 120) : "erro"}`);
          out = { text: "Não foi possível consultar agora. Diga que houve uma falha e que ele pode pedir pelo aplicativo.", isError: true };
        }
        if (out.summary) summary = out.summary;
        results.push({ type: "tool_result", tool_use_id: b.id, content: out.text, ...(out.isError ? { is_error: true } : {}) });
      }
      // o conteúdo inteiro volta para a conversa (inclui os blocos de raciocínio, que a API exige de volta)
      messages.push({ role: "assistant", content }, { role: "user", content: results });
      continue;
    }
    if (res.stop_reason === "refusal" || !text) break;
    return done(cleanReply(text));
  }
  return done(summary ? "Prontinho, montei sua sacola." : WA_FALLBACK);
}

/** Modo simulado: entende "2 x-bacon e 1 coca", busca no banco de verdade e monta a sacola. */
export async function answerOrderSimulated(ctx: OrderContext): Promise<OrderResult> {
  const last = [...ctx.history].reverse().find((m) => m.role === "user")?.body ?? "";
  const wanted = simulatedItems(last);
  const sim = (reply: string): OrderResult => ({ reply, model: "simulado", input_tokens: 0, output_tokens: 0 });
  if (!wanted.length) return sim(SIM_HELP);
  let store: string | null = null;
  const items: { product_id: string; quantity: number }[] = [];
  const missing: string[] = [];
  for (const w of wanted) {
    const found = (await search(ctx.chatId, w.words)).filter((f) => !f.needs_choice && (!store || f.store_id === store));
    if (!found[0]) { missing.push(w.words.join(" ")); continue; }
    store ??= found[0].store_id;
    items.push({ product_id: found[0].product_id, quantity: w.quantity });
  }
  if (!store || !items.length) return sim(`Não achei "${missing.join(", ")}" nas lojas da cidade. Tente escrever o nome do produto de outro jeito, ou peça pelo aplicativo.`);
  const d = await makeDraft(ctx.chatId, store, items);
  if (d.error || !d.draft) return sim(WA_FALLBACK);
  return sim([draftText(d, ctx.appUrl), missing.length ? `Não achei nessa loja: ${missing.join(", ")}.` : null].filter(Boolean).join("\n\n"));
}

export const hasOrderAi = () => KEY.length > 0;
export const orderSimulated = () => !hasOrderAi() && Deno.env.get("IA_SIMULADA") === "1";
