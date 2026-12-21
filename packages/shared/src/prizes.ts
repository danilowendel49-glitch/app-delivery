/** Roleta e pedido premiado: textos e contas usados pelo painel da cidade e pelo app do cliente. */

export type WheelPrizeKind = "valor" | "percentual" | "frete_gratis" | "nada";

export const WHEEL_PRIZE_KIND: Record<WheelPrizeKind, string> = {
  frete_gratis: "Entrega grátis",
  valor: "Desconto em R$",
  percentual: "Desconto em %",
  nada: "Sem prêmio (não foi dessa vez)",
};

/** A roleta aceita até 12 fatias (o banco também recusa mais que isso). */
export const WHEEL_MAX_SLICES = 12;

const brl = (cents: number) => `R$ ${(cents / 100).toFixed(2).replace(".", ",")}`;

/** O que o cliente ganha, em uma frase curta. */
export function wheelPrizeText(kind: WheelPrizeKind, value: number): string {
  if (kind === "frete_gratis") return "Entrega grátis";
  if (kind === "valor") return `${brl(value)} de desconto`;
  if (kind === "percentual") return `${String(value / 100).replace(".", ",")}% de desconto`;
  return "Não foi dessa vez";
}

/**
 * Chance de cada fatia em pontos-base (2500 = 25%), a partir do peso. Só entram as fatias ativas.
 * A soma dá sempre 10000: a sobra do arredondamento vai para as fatias de maior resto.
 */
export function wheelChancesBp(slices: { id: string; weight: number; active?: boolean }[]): Record<string, number> {
  const on = slices.filter((s) => s.active !== false && s.weight > 0);
  const total = on.reduce((a, s) => a + s.weight, 0);
  const out: Record<string, number> = {};
  for (const s of slices) out[s.id] = 0;
  if (total === 0) return out;
  const parts = on.map((s) => ({ id: s.id, floor: Math.floor((s.weight * 10000) / total), rest: (s.weight * 10000) % total }));
  let left = 10000 - parts.reduce((a, p) => a + p.floor, 0);
  for (const p of [...parts].sort((a, b) => b.rest - a.rest)) {
    out[p.id] = p.floor + (left > 0 ? 1 : 0);
    if (left > 0) left -= 1;
  }
  return out;
}

export type RaffleStatus = "rascunho" | "ativo" | "sorteado" | "encerrado" | "cancelado";
export const RAFFLE_STATUS: Record<RaffleStatus, string> = {
  rascunho: "Rascunho",
  ativo: "Ativo",
  sorteado: "Sorteado",
  encerrado: "Encerrado",
  cancelado: "Cancelado",
};

export type RaffleDrawStatus = "aguardando" | "resgatado" | "entregue" | "expirado";
export const RAFFLE_DRAW_STATUS: Record<RaffleDrawStatus, string> = {
  aguardando: "Esperando o ganhador resgatar",
  resgatado: "Ganhador pediu o prêmio",
  entregue: "Prêmio entregue",
  expirado: "Não resgatou no prazo",
};
