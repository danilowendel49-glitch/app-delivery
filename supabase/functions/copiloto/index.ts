// Copiloto da central: resumo do chamado e rascunho de resposta com inteligência artificial.
// Quem chama é a equipe da cidade, pelo Suporte do painel. Esta função NÃO responde o chamado:
// devolve o rascunho, e a pessoa da central ajusta e envia com as permissões normais dela.
// A permissão (equipe da cidade, com segundo fator) é conferida pelo banco, com o login de quem chamou.
import { cors, db, getUser, json } from "../_shared/asaas.ts";
import { type CopilotContext, COPILOT_SCHEMA, copilotSystemPrompt, copilotUserText, parseDraft, simulatedDraft } from "../_shared/copilot-core.ts";

const KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const MODEL = Deno.env.get("ASSISTANT_AI_MODEL") || "claude-haiku-5-5";
const BRAND = Deno.env.get("BRAND_NAME") || "aplicativo";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUS: Record<string, number> = { desligado: 403, limite: 429 };

/** Lê o chamado com o login de quem chamou: o banco só devolve para a equipe da cidade. */
async function readContext(jwt: string, ticketId: string): Promise<(CopilotContext & { error?: string; code?: string }) | null> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/support_ai_context`, {
    method: "POST",
    headers: { apikey: PUBLIC_KEY, Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_ticket: ticketId }),
  });
  if (!res.ok) return null;
  return await res.json();
}

async function draftWithClaude(ctx: CopilotContext) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal: AbortSignal.timeout(45_000),
    headers: { "x-api-key": KEY, "anthropic-version": "2026-10-21", "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL, max_tokens: 4000, system: copilotSystemPrompt(BRAND, ctx.city),
      output_config: { effort: "low", format: { type: "json_schema", schema: COPILOT_SCHEMA } },
      messages: [{ role: "user", content: copilotUserText(ctx, new Date()) }],
    }),
  });
  if (!res.ok) {
    console.error(`Claude API respondeu ${res.status} (copiloto)`);
    return { error: res.status === 429 || res.status === 529 ? "A inteligência artificial está ocupada. Tente de novo em um minuto." : "Não deu para preparar o rascunho agora." };
  }
  const msg = await res.json() as { model?: string; stop_reason?: string; content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
  const usage = { model: msg.model ?? MODEL, input: msg.usage?.input_tokens ?? 0, output: msg.usage?.output_tokens ?? 0 };
  if (msg.stop_reason !== "end_turn") return { error: "A inteligência artificial não conseguiu preparar este rascunho. Responda à mão.", usage };
  const draft = parseDraft((msg.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join(""));
  return draft ? { draft, usage } : { error: "A resposta veio fora do formato. Tente de novo.", usage };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  try {
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const user = await getUser(jwt);
    if (!user) return json({ error: "Entre na sua conta." }, 401);
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    const ticketId = body?.ticket_id;
    if (typeof ticketId !== "string" || !UUID.test(ticketId)) return json({ error: "Chamado inválido." }, 400);

    const simulated = KEY.length === 0;
    if (simulated && Deno.env.get("IA_SIMULADA") !== "1") return json({ error: "A inteligência artificial ainda não foi ligada (falta a chave no cofre)." }, 503);

    const ctx = await readContext(jwt, ticketId);
    if (!ctx) return json({ error: "Chamado não encontrado." }, 404);
    if (ctx.error) return json({ error: ctx.error, code: ctx.code }, STATUS[ctx.code ?? ""] ?? 400);

    const result = simulated ? { draft: simulatedDraft(ctx), usage: { model: "simulado", input: 0, output: 0 } } : await draftWithClaude(ctx);
    if (result.usage) {
      await db.rpc("ai_usage_log", {
        p_city: ctx.city_id, p_profile: user.id, p_kind: "copiloto", p_model: result.usage.model,
        p_input_tokens: result.usage.input, p_output_tokens: result.usage.output,
      });
    }
    if (!("draft" in result) || !result.draft) return json({ error: result.error }, 502);
    return json({ summary: result.draft.resumo, reply: result.draft.resposta, simulated });
  } catch (e) {
    console.error(`copiloto: ${e instanceof Error ? e.message.slice(0, 120) : "erro"}`);
    return json({ error: "Não deu para preparar o rascunho agora." }, 500);
  }
});
