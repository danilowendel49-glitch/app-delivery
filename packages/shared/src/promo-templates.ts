// Promoções prontas da loja: viram um cupom da loja com poucos toques (o desconto sai da parte da loja).
// As regras usam só o que o cupom já entende no banco (app.apply_coupon): mínimo, primeiro pedido,
// teto do percentual, usos por cliente, validade e "mostrar em Meus cupons".
import { endOfTodayISO } from "./menu";
import { cleanCouponExtraRules, couponExtraRulesText, type CouponExtraRules } from "./sale-rules";

export type PromoTemplate = {
  key: string;
  title: string;
  /** Frase curta para a loja entender o que o cliente ganha */
  description: string;
  type: "valor" | "percentual" | "frete_gratis";
  /** Centavos (valor) ou centésimos de % (percentual); 0 no frete grátis */
  value: number;
  rules: { min_order_cents?: number; first_order_only?: boolean; max_discount_cents?: number; per_customer_limit?: number; show_in_app: boolean };
  /** Até quando vale: hoje, fim de semana, 7 dias, 30 dias ou sem prazo */
  validity: "hoje" | "fim_de_semana" | "7_dias" | "30_dias" | "sem_prazo";
  codeSuffix: string;
};

export const PROMO_TEMPLATES: PromoTemplate[] = [
  { key: "primeiro", title: "10% no primeiro pedido", description: "Para quem nunca pediu: 10% de desconto, até R$ 15.",
    type: "percentual", value: 1000, rules: { first_order_only: true, max_discount_cents: 1500, show_in_app: true }, validity: "30_dias", codeSuffix: "BEMVINDO" },
  { key: "frete50", title: "Frete grátis acima de R$ 50", description: "Pedidos a partir de R$ 50 não pagam a entrega.",
    type: "frete_gratis", value: 0, rules: { min_order_cents: 5000, show_in_app: true }, validity: "7_dias", codeSuffix: "FRETE" },
  { key: "hoje5", title: "R$ 5 de desconto hoje", description: "R$ 5 em pedidos a partir de R$ 30, só hoje.",
    type: "valor", value: 500, rules: { min_order_cents: 3000, show_in_app: true }, validity: "hoje", codeSuffix: "HOJE" },
  { key: "fds15", title: "15% no fim de semana", description: "15% de desconto até domingo, até R$ 20.",
    type: "percentual", value: 1500, rules: { max_discount_cents: 2000, show_in_app: true }, validity: "fim_de_semana", codeSuffix: "FDS" },
  { key: "grande10", title: "R$ 10 em pedidos grandes", description: "R$ 10 de desconto em pedidos a partir de R$ 80.",
    type: "valor", value: 1000, rules: { min_order_cents: 8000, show_in_app: true }, validity: "7_dias", codeSuffix: "MAIS10" },
  { key: "volta", title: "Volte sempre: R$ 8 no próximo", description: "R$ 8 em pedidos a partir de R$ 40, para usar uma vez nos próximos 30 dias.",
    type: "valor", value: 800, rules: { min_order_cents: 4000, per_customer_limit: 1, show_in_app: true }, validity: "30_dias", codeSuffix: "VOLTE" },
  { key: "frete_dia", title: "Frete grátis hoje", description: "Nenhum pedido paga a entrega hoje.",
    type: "frete_gratis", value: 0, rules: { show_in_app: true }, validity: "hoje", codeSuffix: "FRETEHOJE" },
];

const DAY = 86_400_000;
/** Fim do prazo da promoção (fuso de Brasília). null = sem prazo. */
export function promoValidTo(validity: PromoTemplate["validity"], now = new Date()): string | null {
  if (validity === "sem_prazo") return null;
  if (validity === "hoje") return endOfTodayISO(now);
  if (validity === "7_dias") return endOfTodayISO(new Date(now.getTime() + 6 * DAY));
  if (validity === "30_dias") return endOfTodayISO(new Date(now.getTime() + 29 * DAY));
  // fim de semana: até o fim do próximo domingo (se hoje é domingo, até hoje)
  const weekday = new Date(now.toLocaleString("en-US", { timeZone: "America/Sao_Paulo" })).getDay();
  return endOfTodayISO(new Date(now.getTime() + ((7 - weekday) % 7) * DAY));
}

/** Código do cupom: letras da loja + o nome da promoção (3 a 20 letras e números, como o painel exige). */
export function promoCode(storeName: string, suffix: string): string {
  const letters = storeName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\(TESTE\)/g, "")
    .split(/[^A-Z0-9]+/).filter((w) => w.length > 2 && !["DOS", "DAS", "DEL"].includes(w))[0] ?? "LOJA";
  return `${letters.slice(0, Math.max(3, 20 - suffix.length))}${suffix}`.slice(0, 20);
}

/** Texto curto do cupom, igual em todo lugar: "10%", "R$ 5,00", "Frete grátis". */
export function promoValueText(t: Pick<PromoTemplate, "type" | "value">, formatBRL: (c: number) => string): string {
  return t.type === "frete_gratis" ? "Frete grátis" : t.type === "percentual" ? `${(t.value / 100).toLocaleString("pt-BR")}%` : formatBRL(t.value);
}

export const isValidCouponCode = (code: string) => /^[A-Z0-9]{3,20}$/.test(code);

// ---------------------------------------------------------------------------
// Cupom da loja em edição: o mesmo rascunho no celular e no computador (criar do zero, a partir de um
// modelo pronto ou editar um que já existe). Só usa o que app.apply_coupon já entende.
// ---------------------------------------------------------------------------
export type StoreCouponDraft = {
  id?: string;
  code: string;
  title: string | null;
  type: PromoTemplate["type"];
  /** Centavos (valor) ou centésimos de % (percentual); 0 no frete grátis */
  value: number;
  rules: Record<string, unknown>;
  valid_to: string | null;
  usage_limit: number | null;
  active: boolean;
};

/** Cupom novo, em branco (10%, mostrar em "Meus cupons"). */
export const blankStoreCoupon = (): StoreCouponDraft => ({ code: "", title: null, type: "percentual", value: 1000, rules: { show_in_app: true }, valid_to: null, usage_limit: null, active: true });

/** Modelo pronto já preenchido: a loja confere, muda o que quiser e publica. */
export function couponDraftFromTemplate(t: PromoTemplate, storeName: string, now = new Date()): StoreCouponDraft {
  return { code: promoCode(storeName, t.codeSuffix), title: t.title, type: t.type, value: t.value, rules: { ...t.rules }, valid_to: promoValidTo(t.validity, now), usage_limit: null, active: true };
}

/** Valor padrão ao trocar o tipo do cupom. */
export const couponDefaultValue = (type: PromoTemplate["type"]) => (type === "percentual" ? 1000 : type === "valor" ? 500 : 0);

/** Confere o rascunho antes de gravar. Devolve a frase do erro, ou null quando está tudo certo. */
export function storeCouponError(d: Pick<StoreCouponDraft, "code" | "type" | "value" | "rules">): string | null {
  if (!isValidCouponCode(d.code.trim().toUpperCase())) return "O código precisa ter de 3 a 20 letras ou números, sem espaço.";
  if (d.type !== "frete_gratis" && !(Number.isInteger(d.value) && d.value > 0)) return "Informe o valor do desconto.";
  if (d.type === "percentual" && d.value > 10000) return "O desconto não pode passar de 100%.";
  const extra = d.rules as CouponExtraRules;
  if (Boolean(extra.from_time) !== Boolean(extra.to_time)) return "Informe o início e o fim do horário do cupom, ou deixe os dois em branco.";
  return null;
}

/** Regras como vão para o banco: tira o que está vazio e o que o cupom da loja não pode ter (segmento). */
export function storeCouponRules(rules: Record<string, unknown>, type: PromoTemplate["type"]): Record<string, unknown> {
  const { payment_methods: _p, order_types: _o, segment_ids: _s, weekdays: _w, from_time: _f, to_time: _t, ...base } = rules;
  void [_p, _o, _s, _w, _f, _t];
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(base)) if (v != null && v !== false && v !== "" && v !== 0) out[k] = v;
  if (type !== "percentual") delete out.max_discount_cents;
  return { ...out, ...cleanCouponExtraRules({ ...(rules as CouponExtraRules), segment_ids: [] }) };
}

/** Linha que vai para a tabela coupons (sem city_id e store_id, que cada tela põe). */
export function storeCouponRow(d: StoreCouponDraft) {
  return {
    code: d.code.trim().toUpperCase(), title: d.title?.trim() || null, type: d.type, value: d.type === "frete_gratis" ? 0 : d.value,
    rules: storeCouponRules(d.rules, d.type), valid_to: d.valid_to || null, usage_limit: d.usage_limit && d.usage_limit > 0 ? d.usage_limit : null, active: d.active,
  };
}

/** Frases das regras do cupom, iguais na lista do celular e do computador. */
export function storeCouponRulesText(c: { rules: Record<string, unknown>; usage_limit: number | null }, formatBRL: (c: number) => string): string[] {
  const r = c.rules;
  return [
    r.min_order_cents ? `mínimo ${formatBRL(Number(r.min_order_cents))}` : null,
    r.max_discount_cents ? `até ${formatBRL(Number(r.max_discount_cents))} de desconto` : null,
    r.first_order_only ? "só primeiro pedido" : null,
    r.per_customer_limit && Number(r.per_customer_limit) > 1 ? `${r.per_customer_limit}x por cliente` : null,
    c.usage_limit ? `${c.usage_limit} usos no total` : null,
    ...couponExtraRulesText(r as CouponExtraRules),
    r.show_in_app ? null : "não aparece em Meus cupons",
  ].filter((x): x is string => Boolean(x));
}
