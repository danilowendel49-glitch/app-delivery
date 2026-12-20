// Conversa com o Mercado Pago (API de pagamentos). Chave só nas variáveis de ambiente, nunca no código.
// A mesma URL serve para teste e produção: o que muda é a chave (credenciais de teste ou de produção).

const MP_URL = Deno.env.get("MERCADOPAGO_API_URL") ?? "https://api.mercadopago.com";
const TOKEN = Deno.env.get("MERCADOPAGO_ACCESS_TOKEN") ?? "";

export const hasMercadoPago = () => TOKEN.length > 0;

export async function mercadoPago<T = Record<string, unknown>>(
  path: string,
  init: { method?: string; body?: unknown; idempotencyKey?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" };
  if (init.idempotencyKey) headers["X-Idempotency-Key"] = init.idempotencyKey;
  const res = await fetch(`${MP_URL}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(data?.message ?? `Mercado Pago respondeu ${res.status}`);
  return data as T;
}

/** Como o Mercado Pago conta o pagamento -> evento que o banco entende (payment_event). */
export function mercadoPagoEvent(status: string | undefined): string | null {
  switch (status) {
    case "approved": return "PAYMENT_RECEIVED";
    case "cancelled": return "PAYMENT_OVERDUE"; // inclui Pix vencido
    case "refunded": return "PAYMENT_REFUNDED";
    case "charged_back": return "PAYMENT_REFUNDED";
    default: return null; // pending, in_process, authorized, rejected (o cliente pode tentar de novo até o prazo)
  }
}

/** Lê "ts=...,v1=..." do cabeçalho x-signature. */
export function parseSignature(header: string | null): { ts: string; v1: string } | null {
  if (!header) return null;
  const parts: Record<string, string> = {};
  for (const piece of header.split(",")) {
    const [k, v] = piece.split("=").map((x) => x?.trim());
    if (k && v) parts[k] = v;
  }
  return parts.ts && parts.v1 ? { ts: parts.ts, v1: parts.v1 } : null;
}

/** Texto que o Mercado Pago assina: id do aviso, id da requisição e horário. */
export const signatureManifest = (dataId: string, requestId: string, ts: string) =>
  `id:${dataId.toLowerCase()};request-id:${requestId};ts:${ts};`;

export async function hmacHex(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
