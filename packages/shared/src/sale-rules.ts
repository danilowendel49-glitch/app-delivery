/**
 * Regras de venda (lote 3): formas de pagamento por loja, regras extras do cupom e Bandeira 2.
 * As chaves são as mesmas do banco (stores.payment_methods, coupons.rules, delivery_surcharges).
 */
export const APP_PAYMENT_METHODS = [
  ["pix_online", "Pix pelo app"],
  ["cartao_online", "Cartão pelo app"],
  ["dinheiro_entrega", "Dinheiro na entrega"],
  ["cartao_entrega", "Cartão na entrega (maquininha)"],
] as const;
export type AppPaymentMethod = (typeof APP_PAYMENT_METHODS)[number][0];

export const WEEKDAYS_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;
export const WEEKDAYS_LONG = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;

export type CouponExtraRules = {
  payment_methods?: string[] | null;
  order_types?: string[] | null;
  segment_ids?: string[] | null;
  weekdays?: number[] | null;
  from_time?: string | null;
  to_time?: string | null;
};

const paymentLabel = (key: string) => APP_PAYMENT_METHODS.find(([k]) => k === key)?.[1] ?? key;

/** "seg, ter e qua" · dias seguidos viram "seg a qua". */
export function weekdaysText(days: readonly number[]): string {
  const d = [...new Set(days)].filter((x) => x >= 0 && x <= 6).sort((a, b) => a - b);
  if (d.length === 0 || d.length === 7) return "todos os dias";
  const names = d.map((x) => WEEKDAYS_SHORT[x]!.toLowerCase());
  const consecutive = d.every((x, i) => i === 0 || x === d[i - 1]! + 1);
  if (consecutive && d.length >= 3) return `${names[0]} a ${names[names.length - 1]}`;
  return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}

/** Frases curtas das regras extras de um cupom, para a lista ("só Pix pelo app", "só retirada", "seg a qui, 18:00 às 23:00"). */
export function couponExtraRulesText(rules: CouponExtraRules, segmentNames: Record<string, string> = {}): string[] {
  const out: string[] = [];
  const pays = rules.payment_methods ?? [];
  if (pays.length > 0 && pays.length < APP_PAYMENT_METHODS.length) out.push(`só ${pays.map(paymentLabel).join(" ou ")}`);
  const types = rules.order_types ?? [];
  if (types.length === 1) out.push(types[0] === "retirada" ? "só retirada" : "só entrega");
  const segs = rules.segment_ids ?? [];
  if (segs.length > 0) out.push(`só ${segs.map((id) => segmentNames[id] ?? "segmento").join(", ")}`);
  const days = rules.weekdays ?? [];
  const hasTime = Boolean(rules.from_time && rules.to_time);
  if ((days.length > 0 && days.length < 7) || hasTime) {
    const dayText = days.length > 0 && days.length < 7 ? weekdaysText(days) : "";
    const timeText = hasTime ? `${rules.from_time} às ${rules.to_time}` : "";
    out.push([dayText, timeText].filter(Boolean).join(", "));
  }
  return out;
}

/** Tira das regras o que está vazio ou igual a "sem restrição", para gravar só o que vale. */
export function cleanCouponExtraRules(rules: CouponExtraRules): CouponExtraRules {
  const out: CouponExtraRules = {};
  const pays = (rules.payment_methods ?? []).filter((k) => APP_PAYMENT_METHODS.some(([x]) => x === k));
  if (pays.length > 0 && pays.length < APP_PAYMENT_METHODS.length) out.payment_methods = pays;
  const types = (rules.order_types ?? []).filter((t) => t === "entrega" || t === "retirada");
  if (types.length === 1) out.order_types = types;
  if ((rules.segment_ids ?? []).length > 0) out.segment_ids = [...new Set(rules.segment_ids)];
  const days = [...new Set(rules.weekdays ?? [])].filter((x) => x >= 0 && x <= 6).sort((a, b) => a - b);
  if (days.length > 0 && days.length < 7) out.weekdays = days;
  if (rules.from_time && rules.to_time && rules.from_time !== rules.to_time) {
    out.from_time = rules.from_time;
    out.to_time = rules.to_time;
  }
  return out;
}

export type Surcharge = { weekday: number; starts_at: string; ends_at: string; extra_cents: number; active: boolean };

/** Acréscimo de horário que vale num dia da semana e hora ("HH:MM"), igual a app.delivery_surcharge no banco. */
export function surchargeAt(list: readonly Surcharge[], weekday: number, time: string): number {
  const t = time.slice(0, 5);
  let best = 0;
  for (const s of list) {
    if (!s.active) continue;
    const a = s.starts_at.slice(0, 5);
    const b = s.ends_at.slice(0, 5);
    const sameDay = s.weekday === weekday && ((a < b && t >= a && t < b) || (a > b && t >= a));
    const dayAfter = s.weekday === (weekday + 6) % 7 && a > b && t < b;
    if (sameDay || dayAfter) best = Math.max(best, s.extra_cents);
  }
  return best;
}
