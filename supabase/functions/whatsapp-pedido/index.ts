// Pedido por WhatsApp com IA. A Meta (WhatsApp Business Platform, Cloud API) chama este endereço a cada
// mensagem que chega no número da operação. A IA conversa, monta a sacola e devolve um link; o cliente
// confere o endereço e paga no aplicativo. Aqui não se fecha pedido nem se toca em dinheiro.
//
// Segurança:
// - só vale aviso com a assinatura da Meta (X-Hub-Signature-256, segredo WHATSAPP_APP_SECRET);
// - o telefone serve só para achar o cadastro no banco e para responder; nunca vai para a IA nem para o registro;
// - quem não tem cadastro recebe o convite e nada dele é guardado.
// Teste no computador: com MENSAGENS_SIMULADAS=1, um POST com o cabeçalho x-cron-secret e o corpo
// {"from","text","id"} faz o mesmo caminho e devolve a resposta em vez de mandar pelo WhatsApp.
import { db, json, sameSecret } from "../_shared/asaas.ts";
import { type ChatRow, cleanUserMessage, maskPersonalData } from "../_shared/assistant-core.ts";
import { answerOrder, answerOrderSimulated, hasOrderAi, orderSimulated } from "../_shared/whatsapp-order.ts";
import { type Inbound, parseInbound, validSignature, WA_AI_NOTE, WA_FALLBACK, WA_LIMIT, WA_ONLY_TEXT, waSignUp } from "../_shared/whatsapp-order-core.ts";

const WA_TOKEN = Deno.env.get("WHATSAPP_TOKEN") ?? "";
const WA_PHONE_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "";
const APP_SECRET = Deno.env.get("WHATSAPP_APP_SECRET") ?? "";
const VERIFY_TOKEN = Deno.env.get("WHATSAPP_VERIFY_TOKEN");
const APP_URL = (Deno.env.get("PUBLIC_APP_URL") ?? "").replace(/\/+$/, "");
const TEST_MODE = Deno.env.get("MENSAGENS_SIMULADAS") === "1";

type Received = { code?: string; chat_id?: string; city?: string; first_name?: string | null; history?: ChatRow[] };

async function send(to: string, body: string): Promise<void> {
  const res = await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE_ID}/messages`, {
    method: "POST",
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { preview_url: false, body: body.slice(0, 4000) } }),
  });
  // o corpo do erro pode trazer o telefone: no registro vai só o código
  if (!res.ok) console.error(`whatsapp-pedido: envio respondeu ${res.status}`);
}

/** Decide a resposta para uma mensagem. null = não responder nada. */
async function handle(m: Inbound): Promise<string | null> {
  const text = m.text === null ? "" : maskPersonalData(cleanUserMessage(m.text));
  const got = await db.rpc<Received>("wa_receive", { p_phone: m.from, p_body: text, p_wa_id: m.id });
  if (got.code === "desligada" || got.code === "repetida") return null;
  if (got.code === "sem_cadastro") return waSignUp(APP_URL);
  if (got.code === "limite") return WA_LIMIT;
  if (got.code === "mensagem" || !got.chat_id) return WA_ONLY_TEXT;

  const ctx = { chatId: got.chat_id, city: got.city ?? "", firstName: got.first_name ?? null, history: got.history ?? [], appUrl: APP_URL };
  let result;
  try {
    if (hasOrderAi()) result = await answerOrder(ctx);
    else if (orderSimulated()) result = await answerOrderSimulated(ctx);
    else result = { reply: WA_FALLBACK, model: "desligada", input_tokens: 0, output_tokens: 0 };
  } catch (e) {
    console.error(`whatsapp-pedido: ${e instanceof Error ? e.message.slice(0, 120) : "erro"}`);
    result = { reply: WA_FALLBACK, model: "falha", input_tokens: 0, output_tokens: 0 };
  }
  // na primeira resposta da conversa a pessoa fica sabendo que fala com uma assistente virtual
  const first = !(got.history ?? []).some((h) => h.role === "assistant");
  const reply = first && !result.reply.includes("assistente virtual") ? `${WA_AI_NOTE} ${result.reply}` : result.reply;
  await db.rpc("assistant_answer", {
    p_chat: got.chat_id, p_body: reply, p_model: result.model, p_input_tokens: result.input_tokens, p_output_tokens: result.output_tokens,
  });
  return reply;
}

Deno.serve(async (req) => {
  // A Meta confere o endereço uma vez, ao cadastrar: devolve o desafio se a senha combinada bater
  if (req.method === "GET") {
    const q = new URL(req.url).searchParams;
    if (q.get("hub.mode") === "subscribe" && sameSecret(q.get("hub.verify_token"), VERIFY_TOKEN)) {
      return new Response(q.get("hub.challenge") ?? "", { status: 200 });
    }
    return json({ error: "Sem permissão" }, 403);
  }
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  if (!APP_URL) return json({ error: "Falta configurar PUBLIC_APP_URL" }, 503);
  const raw = await req.text();
  if (raw.length > 200_000) return json({ error: "Aviso grande demais" }, 413);

  // Só no computador: mensagem de teste, com a senha das tarefas
  if (TEST_MODE && sameSecret(req.headers.get("x-cron-secret"), Deno.env.get("CRON_SECRET"))) {
    const b = JSON.parse(raw || "null") as { from?: unknown; text?: unknown; id?: unknown } | null;
    if (typeof b?.from !== "string" || typeof b.id !== "string") return json({ error: "Mande from, text e id" }, 400);
    try {
      return json({ reply: await handle({ from: b.from, id: b.id, text: typeof b.text === "string" ? b.text : null }) });
    } catch (e) {
      console.error(`whatsapp-pedido: ${e instanceof Error ? e.message.slice(0, 120) : "erro"}`);
      return json({ error: "Falha" }, 500);
    }
  }

  if (!await validSignature(raw, req.headers.get("x-hub-signature-256"), APP_SECRET)) return json({ error: "Assinatura inválida" }, 401);
  if (!WA_TOKEN || !WA_PHONE_ID) return json({ error: "Falta configurar o WhatsApp" }, 503);
  let payload: unknown = null;
  try { payload = JSON.parse(raw); } catch { /* corpo que não é JSON é ignorado */ }
  for (const m of parseInbound(payload)) {
    try {
      const reply = await handle(m);
      if (reply) await send(m.from, reply);
    } catch (e) {
      // 200 mesmo assim: a Meta reenviaria tudo, e as outras mensagens do aviso já foram respondidas
      console.error(`whatsapp-pedido: ${e instanceof Error ? e.message.slice(0, 120) : "erro"}`);
    }
  }
  return json({ ok: true });
});
