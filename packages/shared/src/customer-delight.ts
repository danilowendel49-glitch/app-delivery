// Mimos do app do cliente: saudação pela hora, "Não sei o que pedir" e a retrospectiva do ano.
// Só texto e escolha; nenhum valor de pedido é calculado aqui (o banco é quem soma).
import { formatBRL } from "./money";
import { plural } from "./plural";

/** Hora (0-23) em Brasília, para o app falar "bom dia" certo mesmo com o celular em outro fuso. */
export function hourInSaoPaulo(now: Date = new Date()): number {
  const h = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false }).format(now);
  return Number(h) % 24;
}

export type Greeting = { hello: string; line: string };

/** Saudação do Início: cumprimento pela hora e uma frase sobre o momento do dia. */
export function greetingFor(hour: number, firstName?: string | null): Greeting {
  const name = firstName?.trim().split(/\s+/)[0];
  const who = name ? `, ${name}` : "";
  if (hour >= 5 && hour < 11) return { hello: `Bom dia${who}`, line: "Que tal um café da manhã?" };
  if (hour >= 11 && hour < 15) return { hello: `${hour < 12 ? "Bom dia" : "Boa tarde"}${who}`, line: "O que vai ser no almoço?" };
  if (hour >= 15 && hour < 18) return { hello: `Boa tarde${who}`, line: "Bateu aquela fome da tarde?" };
  if (hour >= 18 && hour < 23) return { hello: `Boa noite${who}`, line: "O que vai ser no jantar?" };
  return { hello: `Boa noite${who}`, line: "Fome de madrugada?" };
}

export type SurpriseProduct = { id: string; price_cents: number; store_id: string };
export const SURPRISE_BUDGETS = [
  { key: "20", label: "Até R$ 20", maxCents: 2000 },
  { key: "35", label: "Até R$ 35", maxCents: 3500 },
  { key: "60", label: "Até R$ 60", maxCents: 6000 },
  { key: "livre", label: "Tanto faz", maxCents: null },
] as const;
export type SurpriseBudget = (typeof SURPRISE_BUDGETS)[number]["key"];

/**
 * "Não sei o que pedir": sorteia um produto que cabe no bolso, sem repetir os que a pessoa já recusou.
 * `random` entra de fora para o teste ser previsível. Devolve null quando não sobra nada.
 */
export function pickSurprise<P extends SurpriseProduct>(
  products: readonly P[], maxCents: number | null, skipped: ReadonlySet<string>, random: () => number = Math.random,
): P | null {
  const fits = products.filter((p) => p.price_cents > 0 && (maxCents == null || p.price_cents <= maxCents));
  const pool = fits.filter((p) => !skipped.has(p.id));
  if (pool.length === 0) return null;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))] ?? null;
}

export type YearReview = {
  year: number;
  orders: number;
  stores?: number;
  spent_cents?: number;
  saved_cents?: number;
  items?: number;
  first_order_at?: string | null;
  top_store?: { name: string; cover_url: string | null; logo_url: string | null; orders: number } | null;
  top_item?: { name: string; quantity: number } | null;
  top_weekday?: number | null;
  top_period?: "madrugada" | "manha" | "tarde" | "noite" | null;
  top_month?: number | null;
  top_percent?: number | null;
};

export type YearSlide = {
  key: "abertura" | "pedidos" | "loja" | "prato" | "horario" | "economia" | "posicao" | "resumo";
  /** Linha pequena em cima */
  eyebrow: string;
  /** Número ou nome grande no meio */
  big: string;
  /** Quando o número grande é uma contagem que sobe na tela */
  countTo?: number;
  /** Frase embaixo */
  text: string;
  photo?: string | null;
};

const WEEKDAY_LONG = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const MONTH_LONG = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const PERIOD_TEXT = { madrugada: "de madrugada", manha: "de manhã", tarde: "à tarde", noite: "à noite" } as const;
const PERIOD_TEAM = { madrugada: "Time coruja", manha: "Time café da manhã", tarde: "Time lanche da tarde", noite: "Time jantar" } as const;

/** Tira o "(teste)" do nome das lojas da demonstração. */
const clean = (name: string) => name.replace(/\s*\(teste\)$/, "");

/** A retrospectiva só é oferecida no Início em dezembro e janeiro (em janeiro, a do ano que passou). */
export function yearReviewSeason(now: Date = new Date()): number | null {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(now).split("-").map(Number);
  if (y == null || m == null) return null;
  if (m === 12) return y;
  if (m === 1) return y - 1;
  return null;
}

/** Monta as telas da retrospectiva, pulando as que não têm o que contar. */
export function yearReviewSlides(r: YearReview, brand: string, cityName?: string | null): YearSlide[] {
  if (!r.orders) return [];
  const slides: YearSlide[] = [
    { key: "abertura", eyebrow: "Retrospectiva", big: `Seu ${r.year}`, text: "Um ano de pedidos em poucos toques. Vamos relembrar?" },
    {
      key: "pedidos", eyebrow: `Em ${r.year} você fez`, big: String(r.orders), countTo: r.orders,
      text: `${r.orders === 1 ? "pedido" : "pedidos"}, em ${plural(r.stores ?? 1, "loja diferente", "lojas diferentes")}` +
        (r.items ? `. Foram ${plural(r.items, "item", "itens")} na sua porta.` : "."),
    },
  ];
  if (r.top_store) {
    slides.push({
      key: "loja", eyebrow: "Sua loja do ano", big: clean(r.top_store.name), photo: r.top_store.cover_url ?? r.top_store.logo_url,
      text: `Você pediu ${plural(r.top_store.orders, "vez", "vezes")} lá. Já pode pedir "o de sempre".`,
    });
  }
  if (r.top_item && r.top_item.quantity > 1) {
    slides.push({ key: "prato", eyebrow: "O que você mais pediu", big: r.top_item.name, text: `Foram ${r.top_item.quantity} no ano. Tem gosto que não muda.` });
  }
  if (r.top_weekday != null && r.top_period) {
    slides.push({
      key: "horario", eyebrow: "Seu momento preferido", big: PERIOD_TEAM[r.top_period],
      text: `Você pede mais ${r.top_weekday === 0 || r.top_weekday === 6 ? "no" : "na"} ${WEEKDAY_LONG[r.top_weekday]} ${PERIOD_TEXT[r.top_period]}` +
        (r.top_month ? `, e ${MONTH_LONG[r.top_month - 1]} foi o mês em que você mais pediu.` : "."),
    });
  }
  if ((r.saved_cents ?? 0) > 0) {
    slides.push({ key: "economia", eyebrow: "Você economizou", big: formatBRL(r.saved_cents ?? 0), text: "com cupons, promoções e cashback. Dinheiro que ficou no seu bolso." });
  }
  if (r.top_percent != null && r.top_percent <= 50) {
    slides.push({
      key: "posicao", eyebrow: cityName ? `Em ${cityName}` : "Na sua cidade", big: `Top ${r.top_percent}%`,
      text: "Você está entre os clientes que mais pediram no ano. Obrigado por comprar de quem é da cidade!",
    });
  }
  slides.push({ key: "resumo", eyebrow: `${brand} · ${r.year}`, big: "Seu ano", text: "Que venha o próximo, com muito pedido bom." });
  return slides;
}

/** Texto curto para a pessoa compartilhar a retrospectiva (sem valores em dinheiro). */
export function yearReviewShareText(r: YearReview, brand: string): string {
  const parts = [`Meu ${r.year} no ${brand}: ${plural(r.orders, "pedido", "pedidos")}`];
  if (r.top_store) parts.push(`loja do ano: ${clean(r.top_store.name)}`);
  if (r.top_item && r.top_item.quantity > 1) parts.push(`o que mais pedi: ${r.top_item.name}`);
  return `${parts.join(", ")}.`;
}

// ---------------------------------------------------------------------------
// Sacola: sugestões para completar o pedido
// ---------------------------------------------------------------------------
export type BagSuggestion = { id: string; priceCents: number };

/**
 * O que oferecer na sacola. Faltando valor para o pedido mínimo, vêm primeiro os itens que já resolvem
 * (do mais barato para o mais caro) e depois os que chegam mais perto. Com o mínimo atingido, os mais
 * baratos primeiro (bebida, sobremesa). Nunca repete o que já está na sacola.
 */
export function pickBagSuggestions<P extends BagSuggestion>(products: P[], inBag: Set<string>, missingCents: number, max = 8): P[] {
  const list = products.filter((p) => p.priceCents > 0 && !inBag.has(p.id));
  if (missingCents <= 0) return [...list].sort((a, b) => a.priceCents - b.priceCents).slice(0, max);
  const solves = list.filter((p) => p.priceCents >= missingCents).sort((a, b) => a.priceCents - b.priceCents);
  const near = list.filter((p) => p.priceCents < missingCents).sort((a, b) => b.priceCents - a.priceCents);
  return [...solves, ...near].slice(0, max);
}
