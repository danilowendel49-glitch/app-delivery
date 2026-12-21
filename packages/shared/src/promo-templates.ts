// Promoções prontas da loja: viram um cupom da loja com poucos toques (o desconto sai da parte da loja).
// As regras usam só o que o cupom já entende no banco (app.apply_coupon): mínimo, primeiro pedido,
// teto do percentual, usos por cliente, validade e "mostrar em Meus cupons".
import { endOfTodayISO } from "./menu";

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
