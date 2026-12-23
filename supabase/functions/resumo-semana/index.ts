// Resumo da semana com IA: texto curto para o franqueado, feito dos números do Dashboard da cidade.
// Quem chama é a equipe da cidade, pelo Dashboard, ou a conta da rede, pela Visão geral (scope "rede").
// Esta função NÃO muda nada: só escreve o resumo.
// A permissão (equipe da cidade ou conta da rede, com segundo fator) é conferida pelo banco, com o login de quem chamou.
import { cors, db, getUser, json } from "../_shared/asaas.ts";
import {
  type NetworkContext, networkSystemPrompt, networkUserText, parseWeekSummary, simulatedNetworkSummary, simulatedWeekSummary,
  WEEK_SCHEMA, type WeekContext, weekSystemPrompt, weekUserText,
} from "../_shared/week-core.ts";

const KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const MODEL = Deno.env.get("ASSISTANT_AI_MODEL") || "claude-haiku-5-5";
const BRAND = Deno.env.get("BRAND_NAME") || "aplicativo";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUS: Record<string, number> = { desligado: 403, limite: 429 };

type Refusal = { error?: string; code?: string };

/** Lê os números com o login de quem chamou: o banco só devolve para a equipe da cidade ou, na rede, para a conta da rede. */
async function readContext<T>(jwt: string, fn: "week_ai_context" | "network_week_ai_context", args: Record<string, string>): Promise<(T & Refusal) | null> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: PUBLIC_KEY, Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!res.ok) return null;
  return await res.json();
}

async function draftWithClaude(system: string, text: string) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal: AbortSignal.timeout(45_000),
    headers: { "x-api-key": KEY, "anthropic-version": "2026-10-21", "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL, max_tokens: 4000, system,
      output_config: { effort: "medium", format: { type: "json_schema", schema: WEEK_SCHEMA } },
      messages: [{ role: "user", content: text }],
    }),
  });
  if (!res.ok) {
    console.error(`Claude API respondeu ${res.status} (resumo)`);
    return { error: res.status === 429 || res.status === 529 ? "A inteligência artificial está ocupada. Tente de novo em um minuto." : "Não deu para escrever o resumo agora." };
  }
  const msg = await res.json() as { model?: string; stop_reason?: string; content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
  const usage = { model: msg.model ?? MODEL, input: msg.usage?.input_tokens ?? 0, output: msg.usage?.output_tokens ?? 0 };
  if (msg.stop_reason !== "end_turn") return { error: "A inteligência artificial não conseguiu escrever o resumo. Tente de novo.", usage };
  const draft = parseWeekSummary((msg.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join(""));
  return draft ? { draft, usage } : { error: "O resumo veio fora do formato. Tente de novo.", usage };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  try {
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const user = await getUser(jwt);
    if (!user) return json({ error: "Entre na sua conta." }, 401);
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    const network = body?.scope === "rede";
    const cityId = body?.city_id;
    if (!network && (typeof cityId !== "string" || !UUID.test(cityId))) return json({ error: "Cidade inválida." }, 400);

    const simulated = KEY.length === 0;
    if (simulated && Deno.env.get("IA_SIMULADA") !== "1") return json({ error: "A inteligência artificial ainda não foi ligada (falta a chave no cofre)." }, 503);

    let result: Awaited<ReturnType<typeof draftWithClaude>>;
    let usageCity: string | null = null;
    if (network) {
      const ctx = await readContext<NetworkContext>(jwt, "network_week_ai_context", {});
      if (!ctx) return json({ error: "Só a conta da rede pede o resumo da rede." }, 403);
      if (ctx.error) return json({ error: ctx.error, code: ctx.code }, STATUS[ctx.code ?? ""] ?? 400);
      result = simulated ? { draft: simulatedNetworkSummary(ctx), usage: { model: "simulado", input: 0, output: 0 } }
        : await draftWithClaude(networkSystemPrompt(BRAND), networkUserText(ctx));
    } else {
      const ctx = await readContext<WeekContext>(jwt, "week_ai_context", { p_city: cityId as string });
      if (!ctx) return json({ error: "Você não tem acesso ao resumo desta cidade." }, 403);
      if (ctx.error) return json({ error: ctx.error, code: ctx.code }, STATUS[ctx.code ?? ""] ?? 400);
      usageCity = ctx.city_id;
      result = simulated ? { draft: simulatedWeekSummary(ctx), usage: { model: "simulado", input: 0, output: 0 } }
        : await draftWithClaude(weekSystemPrompt(BRAND, ctx.city), weekUserText(ctx));
    }
    if (result.usage) {
      await db.rpc("ai_usage_log", {
        p_city: usageCity, p_profile: user.id, p_kind: network ? "resumo_rede" : "resumo", p_model: result.usage.model,
        p_input_tokens: result.usage.input, p_output_tokens: result.usage.output,
      });
    }
    if (!("draft" in result) || !result.draft) return json({ error: result.error }, 502);
    return json({ summary: result.draft, simulated });
  } catch (e) {
    console.error(`resumo-semana: ${e instanceof Error ? e.message.slice(0, 120) : "erro"}`);
    return json({ error: "Não deu para escrever o resumo agora." }, 500);
  }
});
