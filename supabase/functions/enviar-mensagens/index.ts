// Roda a cada minuto (pg_cron + pg_net) quando há mensagem na fila das campanhas.
// Push: Expo Push API. WhatsApp: Cloud API da Meta, com modelo (template) aprovado,
// porque mensagem de marketing iniciada pela empresa só sai por modelo.
// E-mail: Resend, sempre com o link para sair da lista. Só vai para quem aceitou e-mail de propaganda.
// Sem as chaves, marca como "simulado" (dá para ver no painel quem receberia).
import { db, json, now, sameSecret } from "../_shared/asaas.ts";

type Pending = {
  id: string; channel: "push" | "whatsapp" | "email"; message: string; phone: string | null; tokens: string[];
  email: string | null; subject: string | null; unsubscribe: string | null;
};

const WA_TOKEN = Deno.env.get("WHATSAPP_TOKEN") ?? "";
const WA_PHONE_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "";
const WA_TEMPLATE = Deno.env.get("WHATSAPP_TEMPLATE") ?? "";
const WA_LANG = Deno.env.get("WHATSAPP_TEMPLATE_LANG") ?? "pt_BR";
const EXPO_TOKEN = Deno.env.get("EXPO_ACCESS_TOKEN") ?? "";
const SIMULATED = Deno.env.get("MENSAGENS_SIMULADAS") === "1";
const TITLE = Deno.env.get("PUSH_TITLE") ?? "[MARCA]";
const EMAIL_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const EMAIL_FROM = Deno.env.get("EMAIL_FROM") ?? "";
const SITE_URL = (Deno.env.get("PUBLIC_SITE_URL") ?? "").replace(/\/+$/, "");

async function sendPush(p: Pending): Promise<string> {
  if (!p.tokens.length) return "sem_contato";
  if (SIMULATED) return "simulado";
  const res = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(EXPO_TOKEN ? { Authorization: `Bearer ${EXPO_TOKEN}` } : {}) },
    body: JSON.stringify(p.tokens.map((to) => ({ to, title: TITLE, body: p.message, sound: "default" }))),
  });
  if (!res.ok) throw new Error(`Expo respondeu ${res.status}`);
  const out = await res.json();
  const ok = (out?.data ?? []).some((t: { status?: string }) => t.status === "ok");
  if (!ok) throw new Error(out?.data?.[0]?.message ?? "push recusado");
  return "enviado";
}

async function sendWhatsApp(p: Pending): Promise<string> {
  const to = (p.phone ?? "").replace(/\D/g, "");
  if (!to) return "sem_contato";
  if (SIMULATED || !WA_TOKEN || !WA_PHONE_ID || !WA_TEMPLATE) return "simulado";
  const res = await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp", to, type: "template",
      template: { name: WA_TEMPLATE, language: { code: WA_LANG },
        components: [{ type: "body", parameters: [{ type: "text", text: p.message }] }] },
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message ?? `WhatsApp respondeu ${res.status}`);
  }
  return "enviado";
}

async function sendEmail(p: Pending): Promise<string> {
  // Sem e-mail (ou o cliente saiu da lista depois que a campanha entrou na fila): não envia
  if (!p.email || !p.unsubscribe) return "sem_contato";
  if (SIMULATED || !EMAIL_KEY || !EMAIL_FROM || !SITE_URL) return "simulado";
  const out = `${SITE_URL}/sair-da-lista/${p.unsubscribe}`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${EMAIL_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: EMAIL_FROM, to: [p.email], subject: p.subject || TITLE,
      text: `${p.message}\n\n--\nVocê recebe este e-mail porque aceitou promoções do ${TITLE}. Para não receber mais: ${out}`,
      headers: { "List-Unsubscribe": `<${out}>` },
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.message ?? `O envio de e-mail respondeu ${res.status}`);
  }
  return "enviado";
}

Deno.serve(async (req) => {
  if (!sameSecret(req.headers.get("x-cron-secret"), Deno.env.get("CRON_SECRET"))) return json({ error: "Sem permissão" }, 401);
  const pending = await db.rpc<Pending[]>("pending_sends", { max: 200 });
  const done: Record<string, number> = {};
  for (const p of pending) {
    let status = "falhou";
    let error: string | null = null;
    try {
      status = p.channel === "push" ? await sendPush(p) : p.channel === "email" ? await sendEmail(p) : await sendWhatsApp(p);
    } catch (e) {
      error = String((e as Error).message ?? e).slice(0, 300);
    }
    await db.update("campaign_sends", `id=eq.${p.id}`, { status, error, sent_at: now() });
    done[status] = (done[status] ?? 0) + 1;
  }
  return json(done);
});
