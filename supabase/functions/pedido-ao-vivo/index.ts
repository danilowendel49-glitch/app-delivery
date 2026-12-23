// Atualiza a "Atividade ao Vivo" do pedido no iPhone (ilha dinâmica e tela de bloqueio) pela Apple (APNs).
// O banco dispara na hora a cada mudança do pedido (app.live_kick) e, por segurança, a cada minuto se
// ficou algo na fila. Sem a chave da Apple, marca como "simulado" e nada sai.
//
// Segredos (cofre das funções, nunca no código):
//   APNS_KEY_ID      id da chave .p8 criada em developer.apple.com > Keys (com "Apple Push Notifications service")
//   APNS_TEAM_ID     id do time da conta de desenvolvedor da Apple
//   APNS_PRIVATE_KEY conteúdo do arquivo .p8 (com as linhas BEGIN/END)
//   APNS_BUNDLE_ID   id do app do cliente no iPhone (padrão com.appdelivery.cliente, igual ao app.json)
import { db, json, sameSecret } from "../_shared/asaas.ts";

type Item = { id: string; token: string; sandbox: boolean; event: "update" | "end"; props: Record<string, unknown>; created_at: string };

const KEY_ID = Deno.env.get("APNS_KEY_ID") ?? "";
const TEAM_ID = Deno.env.get("APNS_TEAM_ID") ?? "";
const PRIVATE_KEY = (Deno.env.get("APNS_PRIVATE_KEY") ?? "").replace(/\\n/g, "\n");
const BUNDLE_ID = Deno.env.get("APNS_BUNDLE_ID") ?? "com.appdelivery.cliente";
// Mesmo nome do createLiveActivity no app (apps/cliente/src/live/pedido-ao-vivo.ios.tsx)
const ACTIVITY_NAME = "PedidoAoVivo";

const hasKey = () => KEY_ID.length > 0 && TEAM_ID.length > 0 && PRIVATE_KEY.includes("PRIVATE KEY");

const b64url = (data: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

// A Apple aceita o mesmo token de acesso por até 1 hora; renovamos a cada 50 minutos
let cached: { jwt: string; at: number } | null = null;
async function apnsJwt(): Promise<string> {
  if (cached && Date.now() - cached.at < 50 * 60_000) return cached.jwt;
  const pem = PRIVATE_KEY.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const iat = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: "ES256", kid: KEY_ID }))}.${b64url(JSON.stringify({ iss: TEAM_ID, iat }))}`;
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned));
  cached = { jwt: `${unsigned}.${b64url(sig)}`, at: Date.now() };
  return cached.jwt;
}

/** Corpo que a Apple espera para a Atividade do expo-widgets: content-state com name e props em texto. */
export function apnsBody(item: Pick<Item, "event" | "props" | "created_at">) {
  const ts = Math.floor(new Date(item.created_at).getTime() / 1000);
  const aps: Record<string, unknown> = {
    timestamp: ts,
    event: item.event,
    "content-state": { name: ACTIVITY_NAME, props: JSON.stringify(item.props) },
  };
  if (item.event === "end") {
    // Fica na tela de bloqueio um tempo para o cliente ver que acabou: 30 min se entregou, 1 h se cancelou
    aps["dismissal-date"] = ts + (item.props.cancelled ? 3600 : 1800);
  } else {
    // Sem notícia por 1 hora, o iPhone mostra a Atividade apagada (não finge que está tudo certo)
    aps["stale-date"] = ts + 3600;
  }
  return { aps };
}

async function send(item: Item): Promise<{ status: "enviado" | "simulado" | "falhou"; error?: string; dropToken?: boolean }> {
  if (!hasKey()) return { status: "simulado" };
  const host = item.sandbox ? "api.sandbox.push.apple.com" : "api.push.apple.com";
  const res = await fetch(`https://${host}/3/device/${item.token}`, {
    method: "POST",
    headers: {
      authorization: `bearer ${await apnsJwt()}`,
      "apns-push-type": "liveactivity",
      "apns-topic": `${BUNDLE_ID}.push-type.liveactivity`,
      "apns-priority": "10",
      "apns-expiration": String(Math.floor(Date.now() / 1000) + 1800),
      "content-type": "application/json",
    },
    body: JSON.stringify(apnsBody(item)),
  });
  if (res.ok) return { status: "enviado" };
  const reason = ((await res.json().catch(() => ({}))) as { reason?: string }).reason ?? `Apple respondeu ${res.status}`;
  // Atividade fechada pelo cliente ou app apagado: o código não vale mais
  const dropToken = res.status === 410 || reason === "BadDeviceToken" || reason === "Unregistered";
  return { status: "falhou", error: reason, dropToken };
}

Deno.serve(async (req) => {
  if (!sameSecret(req.headers.get("x-cron-secret"), Deno.env.get("CRON_SECRET"))) return json({ error: "Sem permissão" }, 401);
  const items = await db.rpc<Item[]>("claim_live_activities", { max: 100 });
  const done: Record<string, number> = {};
  await Promise.all(items.map(async (item) => {
    let r: Awaited<ReturnType<typeof send>>;
    try {
      r = await send(item);
    } catch (e) {
      r = { status: "falhou", error: e instanceof Error ? e.message : String(e) };
    }
    done[r.status] = (done[r.status] ?? 0) + 1;
    await db.rpc("finish_live_activity", { item: item.id, result: r.status, err: r.error ?? null, drop_token: r.dropToken ?? false })
      .catch(() => null);
  }));
  return json({ ok: true, ...done });
});
