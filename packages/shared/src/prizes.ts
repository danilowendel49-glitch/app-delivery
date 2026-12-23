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

/** Cores das fatias, uma depois da outra (a de "Não foi dessa vez" é sempre cinza). */
export const WHEEL_COLORS = ["#E8461A", "#F59E0B", "#1B1B1F", "#F97316", "#16A34A", "#2563EB", "#DB2777", "#7C3AED"];
export const WHEEL_EMPTY_COLOR = "#D4D4D8";

export function wheelColors(kinds: WheelPrizeKind[]): string[] {
  let n = 0;
  return kinds.map((k) => (k === "nada" ? WHEEL_EMPTY_COLOR : WHEEL_COLORS[n++ % WHEEL_COLORS.length] ?? WHEEL_EMPTY_COLOR));
}

/** Uma fatia para a roleta pronta e para o editor do painel. A chance (weight) é em pontos-base: 2500 = 25%. */
export type WheelSliceDraft = {
  id?: string;
  label: string;
  kind: WheelPrizeKind;
  value: number;
  weight: number;
  min_order_cents: number;
  max_discount_cents: number | null;
  daily_limit: number | null;
  active: boolean;
};

/** A roleta pronta do exemplo do Danilo: o franqueado só ajusta. Soma 100%. */
export const WHEEL_PRESET: WheelSliceDraft[] = [
  { label: "Entrega grátis", kind: "frete_gratis", value: 0, weight: 3000, min_order_cents: 0, max_discount_cents: null, daily_limit: null, active: true },
  { label: "R$ 3 de desconto", kind: "valor", value: 300, weight: 3000, min_order_cents: 2000, max_discount_cents: null, daily_limit: null, active: true },
  { label: "R$ 5 de desconto", kind: "valor", value: 500, weight: 1500, min_order_cents: 3000, max_discount_cents: null, daily_limit: null, active: true },
  { label: "10% de desconto", kind: "percentual", value: 1000, weight: 500, min_order_cents: 3000, max_discount_cents: 1000, daily_limit: null, active: true },
  { label: "Não foi dessa vez", kind: "nada", value: 0, weight: 2000, min_order_cents: 0, max_discount_cents: null, daily_limit: null, active: true },
];

/** Soma das chances das fatias ativas, em pontos-base. A roleta só salva com 10000 (100%). */
export function wheelChanceTotal(slices: { weight: number; active?: boolean }[]): number {
  return slices.filter((s) => s.active !== false).reduce((a, s) => a + (s.weight || 0), 0);
}

/**
 * Quanto um giro custa em média para a operação, em centavos, se o cliente usar o cupom.
 * Entrega grátis vale a entrega média da cidade; desconto em R$ não passa do pedido médio;
 * desconto em % sai do pedido médio, respeitando o teto. Arredonda para o centavo.
 */
export function wheelCostPerSpinCents(
  slices: { kind: WheelPrizeKind; value: number; weight: number; max_discount_cents: number | null; active?: boolean }[],
  avg: { subtotal_cents: number; delivery_fee_cents: number },
): number {
  const total = wheelChanceTotal(slices);
  if (total === 0) return 0;
  let sum = 0;
  for (const s of slices) {
    if (s.active === false) continue;
    const cost = s.kind === "frete_gratis" ? avg.delivery_fee_cents
      : s.kind === "valor" ? Math.min(s.value, avg.subtotal_cents)
        : s.kind === "percentual" ? Math.min(Math.round((avg.subtotal_cents * s.value) / 10000), s.max_discount_cents ?? Infinity)
          : 0;
    sum += cost * s.weight;
  }
  return Math.round(sum / total);
}

/**
 * Quantos graus a roda precisa girar (no sentido do relógio) para a fatia `index` parar embaixo do ponteiro, que fica
 * no alto. As fatias têm o mesmo tamanho; a fatia 0 começa no alto. `from` é o giro atual da roda, para o próximo
 * giro continuar de onde parou; `turns` voltas inteiras antes de parar e `jitter` (de -0,4 a 0,4) tira do centro.
 */
export function wheelStopRotation(index: number, count: number, from = 0, turns = 5, jitter = 0): number {
  const slice = 360 / count;
  const target = 360 - (index * slice + slice / 2 + jitter * slice);
  const base = from - (from % 360) + turns * 360;
  return base + (((target % 360) + 360) % 360);
}

/** Caminho SVG de uma fatia com o mesmo tamanho das outras, numa roda de raio r com centro em (r, r). */
export function wheelSlicePath(index: number, count: number, r: number): string {
  if (count === 1) return `M ${r} 0 A ${r} ${r} 0 1 1 ${r - 0.01} 0 Z`;
  const a0 = ((index * 360) / count - 90) * (Math.PI / 180);
  const a1 = (((index + 1) * 360) / count - 90) * (Math.PI / 180);
  const x0 = r + r * Math.cos(a0), y0 = r + r * Math.sin(a0);
  const x1 = r + r * Math.cos(a1), y1 = r + r * Math.sin(a1);
  const large = 360 / count > 180 ? 1 : 0;
  const f = (n: number) => Number(n.toFixed(2));
  return `M ${r} ${r} L ${f(x0)} ${f(y0)} A ${r} ${r} 0 ${large} 1 ${f(x1)} ${f(y1)} Z`;
}

/** Ângulo (graus, 0 = alto, sentido do relógio) do meio da fatia, para escrever o texto dela. */
export const wheelSliceMiddle = (index: number, count: number) => (index + 0.5) * (360 / count);

/**
 * Onde escrever o nome da fatia: no meio dela, a 60% do raio, ao longo do raio. Do lado esquerdo da roda o texto
 * vira de lado, para nunca ficar de cabeça para baixo. `angle` é a rotação do texto em graus.
 */
export function wheelLabelPlacement(index: number, count: number, r: number): { x: number; y: number; angle: number } {
  const mid = wheelSliceMiddle(index, count);
  const rad = (mid * Math.PI) / 180;
  const d = r * 0.6;
  const f = (n: number) => Number(n.toFixed(2));
  return { x: f(r + d * Math.sin(rad)), y: f(r - d * Math.cos(rad)), angle: mid <= 180 ? mid - 90 : mid - 270 };
}

/** Texto curto para a fatia da roda (cabe em até 2 linhas). */
export function wheelShortText(kind: WheelPrizeKind, value: number): string {
  if (kind === "frete_gratis") return "Entrega grátis";
  if (kind === "valor") return `R$ ${value % 100 === 0 ? value / 100 : (value / 100).toFixed(2).replace(".", ",")} off`;
  if (kind === "percentual") return `${String(value / 100).replace(".", ",")}% off`;
  return "Tente de novo";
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
