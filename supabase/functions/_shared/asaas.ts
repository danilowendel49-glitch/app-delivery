// Conversa com o Asaas (API v3). Chave só nas variáveis de ambiente, nunca no código.
// Sandbox: https://api-sandbox.asaas.com/v3 · Produção: https://api.asaas.com/v3

export const ASAAS_URL = Deno.env.get("ASAAS_API_URL") ?? "https://api-sandbox.asaas.com/v3";
const KEY = Deno.env.get("ASAAS_API_KEY") ?? "";

export const hasAsaas = () => KEY.length > 0;
/** Sem chave do Asaas e com PAGAMENTO_SIMULADO=1: só para teste local, nunca em produção. */
export const simulationOn = () => !hasAsaas() && Deno.env.get("PAGAMENTO_SIMULADO") === "1";
/** O mesmo, para qualquer gateway: só simula quando o gateway da cidade está sem chave. */
export const simulationFor = (hasKey: boolean) => !hasKey && Deno.env.get("PAGAMENTO_SIMULADO") === "1";

export async function asaas<T = Record<string, unknown>>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${ASAAS_URL}${path}`, {
    method: init.method ?? "GET",
    headers: { access_token: KEY, "Content-Type": "application/json", "User-Agent": "app-delivery" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const msg = data?.errors?.[0]?.description ?? `Asaas respondeu ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

/** Centavos -> reais com 2 casas, do jeito que o Asaas pede (número). */
export const toReais = (cents: number) => Math.round(cents) / 100;
/** Reais (número do Asaas) -> centavos inteiros. */
export const toCents = (reais: number) => Math.round(reais * 100);

/** Data de hoje em Goiás (AAAA-MM-DD), para o vencimento da cobrança. */
export const todaySP = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

// ---------------------------------------------------------------------------
// Banco com a chave de serviço (sem biblioteca: só a API REST do Supabase)
// ---------------------------------------------------------------------------
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

async function rest<T>(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: {
      apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json",
      Prefer: init.prefer ?? "return=representation",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Banco respondeu ${res.status}: ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : null) as T;
}

export const db = {
  /** db.select("orders", "id=eq.123&select=id,status") */
  select: <T>(table: string, query: string) => rest<T[]>(`${table}?${query}`),
  one: async <T>(table: string, query: string) => (await rest<T[]>(`${table}?${query}`))[0] ?? null,
  update: async <T>(table: string, filter: string, body: Record<string, unknown>) =>
    (await rest<T[]>(`${table}?${filter}`, { method: "PATCH", body }))[0] ?? null,
  insert: <T>(table: string, body: Record<string, unknown>) => rest<T[]>(table, { method: "POST", body }),
  rpc: <T>(fn: string, args: Record<string, unknown>) => rest<T>(`rpc/${fn}`, { method: "POST", body: args }),
};

/** Quem está chamando (pelo login do app). */
export async function getUser(jwt: string): Promise<{ id: string; email: string | null } | null> {
  if (!jwt) return null;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${jwt}` } });
  if (!res.ok) return null;
  const u = await res.json();
  return u?.id ? { id: u.id, email: typeof u.email === "string" && u.email ? u.email : null } : null;
}

export const now = () => new Date().toISOString();

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

/** Compara segredos sem vazar pelo tempo de resposta. */
export function sameSecret(a: string | null, b: string | undefined): boolean {
  if (!a || !b) return false;
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
