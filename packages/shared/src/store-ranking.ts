// Ordem das lojas no app do cliente.
//
// A cidade escolhe o modo (Gerenciar lojas):
//   misturada  padrão. Destaques fixados pela cidade no alto; o resto por uma nota que mistura
//              distância até o endereço do cliente, avaliação e rapidez (como iFood e Rappi fazem).
//   perto      só a distância até o endereço do cliente.
//   manual     a posição que a cidade escolheu (1º, 2º, 3º...).
// O cliente ainda pode reordenar por conta própria ("Ordenar por").
// Em qualquer modo, loja aberta vem antes de loja fechada.

export const STORE_ORDER_MODES = [
  { key: "misturada", label: "Misturada com destaques", hint: "Destaques no alto; o resto pela distância até o cliente, avaliação e rapidez." },
  { key: "perto", label: "Mais perto do cliente", hint: "Primeiro as lojas mais perto do endereço de entrega." },
  { key: "manual", label: "Manual", hint: "A ordem que a cidade escolhe com as setas." },
] as const;
export type StoreOrderMode = (typeof STORE_ORDER_MODES)[number]["key"];
export const DEFAULT_STORE_ORDER_MODE: StoreOrderMode = "misturada";
/** Quantas lojas a cidade pode fixar como destaque no modo misturado. */
export const MAX_FEATURED_STORES = 5;

export function storeOrderMode(raw: unknown): StoreOrderMode {
  return STORE_ORDER_MODES.some((m) => m.key === raw) ? (raw as StoreOrderMode) : DEFAULT_STORE_ORDER_MODE;
}

export const CUSTOMER_SORTS = [
  { key: "padrao", label: "Para você" },
  { key: "perto", label: "Mais perto" },
  { key: "avaliacao", label: "Melhor nota" },
  { key: "rapidas", label: "Rápidas" },
] as const;
export type CustomerSort = (typeof CUSTOMER_SORTS)[number]["key"];

export type OrderableStore = {
  name: string;
  open: boolean;
  /** posição escolhida pela cidade (menor primeiro) */
  position?: number | null;
  /** fixada no alto pela cidade (modo misturado) */
  featured?: boolean;
  rating?: number | null;
  prep_minutes?: number | null;
  /** distância em metros até o endereço do cliente (null quando não sabemos) */
  distanceM?: number | null;
};

/** Até esta distância a loja ganha pontos por estar perto (cidades pequenas do interior). */
const NEAR_LIMIT_M = 8000;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * Nota de 0 a 1 do modo misturado: 50% distância, 30% avaliação, 20% rapidez.
 * Sem distância conhecida, todas as lojas ficam empatadas nesse quesito.
 * Loja sem avaliação (nova) fica no meio, para não sumir no fim da lista.
 */
export function storeScore(s: OrderableStore): number {
  const near = s.distanceM == null ? 0.5 : clamp01(1 - s.distanceM / NEAR_LIMIT_M);
  const rate = s.rating == null ? 0.6 : clamp01((Number(s.rating) - 3) / 2);
  const speed = s.prep_minutes == null ? 0.5 : clamp01((60 - s.prep_minutes) / 45);
  return 0.5 * near + 0.3 * rate + 0.2 * speed;
}

const byName = (a: OrderableStore, b: OrderableStore) => a.name.localeCompare(b.name, "pt-BR");
const asc = (x: number | null | undefined, y: number | null | undefined) => {
  const a = x ?? Number.POSITIVE_INFINITY;
  const b = y ?? Number.POSITIVE_INFINITY;
  return a === b ? 0 : a < b ? -1 : 1;
};

/** Lista ordenada (não altera a original). */
export function sortStoresForApp<T extends OrderableStore>(stores: readonly T[], mode: StoreOrderMode, sort: CustomerSort = "padrao"): T[] {
  const rule = (a: T, b: T): number => {
    if (sort === "perto") return asc(a.distanceM, b.distanceM) || storeScore(b) - storeScore(a);
    if (sort === "avaliacao") return (Number(b.rating ?? 0) - Number(a.rating ?? 0)) || storeScore(b) - storeScore(a);
    if (sort === "rapidas") return asc(a.prep_minutes, b.prep_minutes) || storeScore(b) - storeScore(a);
    if (mode === "manual") return asc(a.position, b.position);
    if (mode === "perto") return asc(a.distanceM, b.distanceM) || asc(a.position, b.position);
    // misturada: destaques no alto, na ordem da cidade; depois a nota
    return Number(Boolean(b.featured)) - Number(Boolean(a.featured))
      || (a.featured && b.featured ? asc(a.position, b.position) : storeScore(b) - storeScore(a));
  };
  return [...stores].sort((a, b) => Number(b.open) - Number(a.open) || rule(a, b) || byName(a, b));
}
