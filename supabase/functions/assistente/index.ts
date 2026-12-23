// Atendente com inteligência artificial do app do cliente ("Precisa de ajuda?") e do entregador (audience "parceiro").
// Recebe a mensagem da pessoa logada, responde com a IA e, quando precisa de gente, abre um chamado
// na central. Não muda pedido nem dinheiro. Liga por cidade (regra ai_assistant_enabled) e tem limite
// de mensagens por dia por pessoa. A chave da IA é da operação (ANTHROPIC_API_KEY no cofre).
import { cors, db, getUser, json } from "../_shared/asaas.ts";
import { answer, answerSimulated, assistantSimulated, hasAssistantAi } from "../_shared/assistant.ts";
import { type ChatRow, cleanUserMessage, FALLBACK_REPLY, maskPersonalData } from "../_shared/assistant-core.ts";
import { PARTNER_FALLBACK } from "../_shared/partner-assistant-core.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUS: Record<string, number> = { mensagem: 400, desligada: 403, login: 401, limite: 429, conversa: 404 };

type Received = {
  error?: string; code?: string; chat_id: string; status: string; city: string; first_name: string | null;
  remaining_today: number; history: ChatRow[];
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  try {
    const user = await getUser((req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, ""));
    if (!user) return json({ error: "Entre na sua conta para conversar." }, 401);
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    const cityId = body?.city_id, chatId = body?.chat_id ?? null;
    if (typeof cityId !== "string" || !UUID.test(cityId)) return json({ error: "Escolha a cidade." }, 400);
    const audience = body?.audience === "parceiro" ? "parceiro" as const : "cliente" as const;
    if (chatId !== null && (typeof chatId !== "string" || !UUID.test(chatId))) return json({ error: "Conversa inválida." }, 400);
    // CPF, telefone, e-mail e cartão digitados sem precisar saem antes de guardar e antes de ir para a IA
    const message = maskPersonalData(cleanUserMessage(body?.message));
    if (!message) return json({ error: "Escreva sua mensagem." }, 400);

    const simulated = !hasAssistantAi();
    if (simulated && !assistantSimulated()) return json({ error: "A assistente virtual ainda não foi ligada. Use \"Mandar uma mensagem\" para falar com a central." }, 503);

    const got = await db.rpc<Received>("assistant_receive", { p_profile: user.id, p_city: cityId, p_chat: chatId, p_body: message, p_audience: audience });
    if (got.error) return json({ error: got.error, code: got.code }, STATUS[got.code ?? ""] ?? 400);

    const ctx = { chatId: got.chat_id, city: got.city, firstName: got.first_name, history: got.history, audience };
    let result;
    try {
      result = simulated ? await answerSimulated(ctx) : await answer(ctx);
    } catch (e) {
      console.error(`assistente: ${e instanceof Error ? e.message.slice(0, 120) : "erro"}`);
      result = { reply: audience === "parceiro" ? PARTNER_FALLBACK : FALLBACK_REPLY, handedOff: false, model: "falha", input_tokens: 0, output_tokens: 0 };
    }
    await db.rpc("assistant_answer", {
      p_chat: got.chat_id, p_body: result.reply, p_model: result.model, p_input_tokens: result.input_tokens, p_output_tokens: result.output_tokens,
    });
    return json({
      chat_id: got.chat_id, reply: result.reply, handed_off: result.handedOff || got.status === "encaminhada",
      remaining_today: got.remaining_today, simulated,
    });
  } catch (e) {
    console.error(`assistente: ${e instanceof Error ? e.message.slice(0, 120) : "erro"}`);
    return json({ error: "Não deu para conversar agora. Tente de novo em instantes." }, 500);
  }
});
