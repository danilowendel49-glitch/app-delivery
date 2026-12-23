// "Pronto para ligar": diz ao painel da rede se as chaves de produção estão no cofre e se algum modo
// de simulação ficou ligado. Só responde sim ou não: nenhum valor de chave sai daqui.
import { cors, db, getUser, json } from "../_shared/asaas.ts";

const has = (name: string) => (Deno.env.get(name) ?? "").trim().length > 0;
const on = (name: string) => Deno.env.get(name) === "1";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  const user = await getUser((req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, ""));
  if (!user) return json({ error: "Faça login primeiro" }, 401);
  const roles = await db.select<{ role: string }>("user_roles", `profile_id=eq.${user.id}&role=eq.rede_admin&select=role&limit=1`);
  if (roles.length === 0) return json({ error: "Só a conta da rede acessa" }, 403);

  // O que só o banco sabe: senhas das tarefas automáticas no cofre dele e tarefas falhando
  type Server = { vault_project_url: boolean; vault_cron_secret: boolean; jobs_failing: string[]; phones_cliente: number; phones_parceiro: number; push_failed_24h: number };
  const server = await db.rpc<Server>("server_ready", {}).catch(() => null);

  const asaasUrl = Deno.env.get("ASAAS_API_URL") ?? "";
  return json({
    asaas_key: has("ASAAS_API_KEY"),
    asaas_webhook: has("ASAAS_WEBHOOK_TOKEN"),
    // Sem endereço configurado, o Asaas aponta para o ambiente de testes (sandbox)
    asaas_production: asaasUrl.length > 0 && !asaasUrl.includes("sandbox"),
    mercadopago_key: has("MERCADOPAGO_ACCESS_TOKEN"),
    mercadopago_webhook: has("MERCADOPAGO_WEBHOOK_SECRET"),
    // O envio precisa dos três: sem o modelo aprovado pela Meta, toda mensagem vira "simulada" em silêncio
    whatsapp: has("WHATSAPP_TOKEN") && has("WHATSAPP_PHONE_NUMBER_ID") && has("WHATSAPP_TEMPLATE"),
    whatsapp_template: has("WHATSAPP_TEMPLATE"),
    push: has("EXPO_ACCESS_TOKEN"),
    live_activity: has("APNS_KEY_ID") && has("APNS_TEAM_ID") && has("APNS_PRIVATE_KEY"),
    email: has("RESEND_API_KEY") && has("EMAIL_FROM") && has("PUBLIC_SITE_URL"),
    menu_ai: has("ANTHROPIC_API_KEY"),
    cron_secret: has("CRON_SECRET"),
    server,
    simulated_payment: on("PAGAMENTO_SIMULADO"),
    simulated_messages: on("MENSAGENS_SIMULADAS"),
    simulated_ai: on("IA_SIMULADA"),
  });
});
