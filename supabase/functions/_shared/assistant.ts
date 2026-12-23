// Atendente com inteligência artificial: a conversa com a Claude API (Anthropic) e as ferramentas.
// Chave só nas variáveis de ambiente (cofre). Sem biblioteca, como em menu-ai.ts: HTTP direto.
// Tudo o que a IA lê ou faz passa pelas funções do banco assistant_* (só dados da própria pessoa).
import { db } from "./asaas.ts";
import {
  cleanReply, CUSTOMER_TOOLS, customerSystemPrompt, FALLBACK_REPLY, HANDOFF_NOTE, type OrderBrief, type OrderDetail, orderDetailText,
  ordersText, parseToolCall, simulatedOrdersReply, simulatedPlan, simulatedStoresReply, type StoreBrief, storesText, toApiMessages,
  type ChatRow, type ToolCall,
} from "./assistant-core.ts";
import {
  PARTNER_FALLBACK, PARTNER_HANDOFF_NOTE, PARTNER_TOOLS, type PartnerDelivery, partnerDeliveriesText, partnerSimulatedDeliveries,
  partnerSimulatedPlan, partnerSimulatedSummary, type PartnerSummary, partnerSummaryText, partnerSystemPrompt, parsePartnerToolCall,
  type PartnerToolCall,
} from "./partner-assistant-core.ts";

const KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
// Modelo econômico por padrão: atendimento é conversa curta e de muito volume. Para trocar,
// definir ASSISTANT_AI_MODEL nos segredos das funções (ex.: claude-sonnet-5-6).
const MODEL = Deno.env.get("ASSISTANT_AI_MODEL") || "claude-haiku-5-5";
const EFFORT = Deno.env.get("ASSISTANT_AI_EFFORT") || "low";
const BRAND = Deno.env.get("BRAND_NAME") || "aplicativo";
/** Quantas idas e voltas com ferramentas cabem em uma resposta. */
const MAX_STEPS = 5;
const TIMEOUT_MS = 45_000;

export const hasAssistantAi = () => KEY.length > 0;
/** Sem chave e com IA_SIMULADA=1: respostas prontas. Só para teste e demonstração. */
export const assistantSimulated = () => !hasAssistantAi() && Deno.env.get("IA_SIMULADA") === "1";

export type Audience = "cliente" | "parceiro";
export type AssistantContext = { chatId: string; city: string; firstName: string | null; history: ChatRow[]; audience?: Audience };
export type AssistantResult = { reply: string; handedOff: boolean; model: string; input_tokens: number; output_tokens: number };

type Block =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: string; [k: string]: unknown };
type ApiResponse = { content?: Block[]; stop_reason?: string; model?: string; usage?: { input_tokens?: number; output_tokens?: number } };

/** Executa uma ferramenta. Devolve o texto que a IA vai ler e se o caso foi passado para a central. */
async function runTool(call: ToolCall, chatId: string): Promise<{ text: string; handedOff?: boolean; isError?: boolean }> {
  if (call.name === "listar_pedidos") {
    return { text: ordersText(await db.rpc<OrderBrief[]>("assistant_orders", { p_chat: chatId })) };
  }
  if (call.name === "ver_pedido") {
    const found = await db.rpc<OrderDetail[]>("assistant_orders", { p_chat: chatId, p_number: call.numero });
    return found[0]
      ? { text: orderDetailText(found[0], new Date()) }
      : { text: `Este cliente não tem pedido com o número ${call.numero}. Confira o número com ele ou use listar_pedidos.`, isError: true };
  }
  if (call.name === "listar_lojas") {
    return { text: storesText(await db.rpc<StoreBrief[]>("assistant_stores", { p_chat: chatId })) };
  }
  const r = await db.rpc<{ ticket_id?: string; already?: boolean; error?: string }>("assistant_handoff", {
    p_chat: chatId, p_category: call.categoria, p_summary: call.resumo, p_order_number: call.numero_do_pedido,
  });
  if (r.error) return { text: r.error, isError: true };
  return {
    handedOff: true,
    text: r.already
      ? "Esta conversa já foi passada para a central antes; o chamado continua aberto. Avise o cliente que a resposta chega em \"Precisa de ajuda?\"."
      : "Chamado aberto na central. Avise o cliente que a equipe vai responder em \"Precisa de ajuda?\", dentro do app.",
  };
}

/** Ferramentas do entregador: só leem os dados dele, menos o encaminhamento. */
async function runPartnerTool(call: PartnerToolCall, chatId: string): Promise<{ text: string; handedOff?: boolean; isError?: boolean }> {
  if (call.name === "meu_resumo") return { text: partnerSummaryText(await db.rpc<PartnerSummary | null>("assistant_partner_summary", { p_chat: chatId })) };
  if (call.name === "minhas_entregas") return { text: partnerDeliveriesText(await db.rpc<PartnerDelivery[]>("assistant_partner_deliveries", { p_chat: chatId })) };
  const r = await db.rpc<{ ticket_id?: string; already?: boolean; error?: string }>("assistant_handoff", {
    p_chat: chatId, p_category: call.categoria, p_summary: call.resumo, p_order_number: call.numero_do_pedido,
  });
  if (r.error) return { text: r.error, isError: true };
  return {
    handedOff: true,
    text: r.already
      ? "Esta conversa já foi passada para a central antes; o chamado continua aberto. Avise que a resposta chega em Ocorrências, no Perfil."
      : "Chamado aberto na central. Avise o entregador que a equipe vai responder em Ocorrências, no Perfil.",
  };
}

async function callClaude(system: string, messages: unknown[], tools: unknown = CUSTOMER_TOOLS): Promise<ApiResponse> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "x-api-key": KEY, "anthropic-version": "2026-10-21", "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL, max_tokens: 4000, system, tools, messages,
      output_config: { effort: EFFORT },
    }),
  });
  if (!res.ok) {
    // o corpo do erro pode repetir a conversa: no registro vai só o código
    console.error(`Claude API respondeu ${res.status} (assistente)`);
    throw new Error(`Claude API ${res.status}`);
  }
  return await res.json() as ApiResponse;
}

/** Responde à última mensagem da conversa. Nunca lança erro para o cliente: na dúvida, oferece a central. */
export async function answer(ctx: AssistantContext, now = new Date()): Promise<AssistantResult> {
  const partner = ctx.audience === "parceiro";
  const prompt = { brand: BRAND, city: ctx.city, firstName: ctx.firstName, now };
  const system = partner ? partnerSystemPrompt(prompt) : customerSystemPrompt(prompt);
  const tools = partner ? PARTNER_TOOLS : CUSTOMER_TOOLS;
  const messages: unknown[] = toApiMessages(ctx.history);
  let input = 0, output = 0, handedOff = false, model = MODEL;

  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await callClaude(system, messages, tools);
    input += res.usage?.input_tokens ?? 0;
    output += res.usage?.output_tokens ?? 0;
    model = res.model ?? model;
    const content = res.content ?? [];
    const text = content.filter((b): b is { type: "text"; text: string } => b.type === "text").map((b) => b.text).join("\n").trim();

    if (res.stop_reason === "tool_use") {
      const results = [];
      for (const b of content) {
        if (b.type !== "tool_use") continue;
        const use = b as { type: "tool_use"; id: string; name: string; input: unknown };
        let out: { text: string; handedOff?: boolean; isError?: boolean };
        try {
          if (partner) {
            const parsed = parsePartnerToolCall(use.name, use.input);
            out = "error" in parsed ? { text: parsed.error, isError: true } : await runPartnerTool(parsed, ctx.chatId);
          } else {
            const parsed = parseToolCall(use.name, use.input);
            out = "error" in parsed ? { text: parsed.error, isError: true } : await runTool(parsed, ctx.chatId);
          }
        } catch (e) {
          console.error(`assistente: ferramenta ${use.name} falhou: ${e instanceof Error ? e.message.slice(0, 120) : "erro"}`);
          out = { text: "Não foi possível consultar agora. Diga que houve uma falha e ofereça passar para a central.", isError: true };
        }
        handedOff ||= !!out.handedOff;
        results.push({ type: "tool_result", tool_use_id: use.id, content: out.text, ...(out.isError ? { is_error: true } : {}) });
      }
      // o conteúdo inteiro volta para a conversa (inclui os blocos de raciocínio, que a API exige de volta)
      messages.push({ role: "assistant", content }, { role: "user", content: results });
      continue;
    }
    if (res.stop_reason === "refusal" || !text) break;
    return { reply: cleanReply(text), handedOff, model, input_tokens: input, output_tokens: output };
  }
  return { reply: handedOff ? (partner ? PARTNER_HANDOFF_NOTE : HANDOFF_NOTE) : (partner ? PARTNER_FALLBACK : FALLBACK_REPLY), handedOff, model, input_tokens: input, output_tokens: output };
}

/** Modo simulado: as mesmas consultas ao banco, com respostas prontas no lugar da IA. */
export async function answerSimulated(ctx: AssistantContext): Promise<AssistantResult> {
  const last = [...ctx.history].reverse().find((m) => m.role === "user")?.body ?? "";
  if (ctx.audience === "parceiro") {
    const p = partnerSimulatedPlan(last);
    let text: string, passed = false;
    if (p.kind === "summary") text = partnerSimulatedSummary(await db.rpc<PartnerSummary | null>("assistant_partner_summary", { p_chat: ctx.chatId }));
    else if (p.kind === "deliveries") text = partnerSimulatedDeliveries(await db.rpc<PartnerDelivery[]>("assistant_partner_deliveries", { p_chat: ctx.chatId }));
    else if (p.kind === "handoff") {
      const r = await runPartnerTool({ name: "encaminhar_para_central", categoria: p.categoria, resumo: p.resumo, numero_do_pedido: null }, ctx.chatId);
      passed = !!r.handedOff;
      text = passed ? PARTNER_HANDOFF_NOTE : PARTNER_FALLBACK;
    } else text = p.text;
    return { reply: text, handedOff: passed, model: "simulado", input_tokens: 0, output_tokens: 0 };
  }
  const plan = simulatedPlan(last);
  let reply: string, handedOff = false;
  if (plan.kind === "orders") reply = simulatedOrdersReply(await db.rpc<OrderBrief[]>("assistant_orders", { p_chat: ctx.chatId }));
  else if (plan.kind === "stores") reply = simulatedStoresReply(await db.rpc<StoreBrief[]>("assistant_stores", { p_chat: ctx.chatId }));
  else if (plan.kind === "handoff") {
    const r = await runTool({ name: "encaminhar_para_central", categoria: plan.categoria, resumo: plan.resumo, numero_do_pedido: null }, ctx.chatId);
    handedOff = !!r.handedOff;
    reply = handedOff ? HANDOFF_NOTE : FALLBACK_REPLY;
  } else reply = plan.text;
  return { reply, handedOff, model: "simulado", input_tokens: 0, output_tokens: 0 };
}
