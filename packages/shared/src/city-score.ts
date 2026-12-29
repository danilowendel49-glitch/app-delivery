// Ranking e saúde das cidades no painel da rede: o banco manda os números do período,
// aqui viram nota de 0 a 100, motivo de cada ponto perdido, ritmo da meta e períodos prontos.

export type CityMetrics = {
  orders: number; prev_orders: number; sold_cents: number; prev_sold_cents: number;
  cancelled: number; customers: number; repeat_customers: number;
  avg_delivery_min: number | null; rating: number | null;
};

export type CityTone = "ok" | "warn" | "bad";
export type CityHealth = { score: number | null; label: string; tone: CityTone | null; reasons: string[] };

/** Abaixo disso a nota ainda não diz nada (cidade nova ou parada). */
export const CITY_MIN_ORDERS = 10;

const clamp = (n: number) => Math.max(0, Math.min(1, n));
/** 1 no melhor valor, 0 no pior, linha reta no meio. */
const scale = (value: number, best: number, worst: number) => clamp((value - worst) / (best - worst));

/** Variação em % contra o período anterior; null quando não há base. */
export function growthPct(cur: number, prev: number): number | null {
  if (!prev) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

export const cancelPct = (m: Pick<CityMetrics, "orders" | "cancelled">) =>
  m.orders + m.cancelled ? Math.round((m.cancelled / (m.orders + m.cancelled)) * 1000) / 10 : 0;

export const repeatPct = (m: Pick<CityMetrics, "customers" | "repeat_customers">) =>
  m.customers ? Math.round((m.repeat_customers / m.customers) * 100) : 0;

/** Pedidos por mil habitantes em 30 dias: compara cidade pequena com cidade grande de igual para igual. */
export function ordersPerThousand(orders: number, population: number | null, days: number): number | null {
  if (!population || population <= 0 || days <= 0) return null;
  return Math.round(((orders / population) * 1000 * (30 / days)) * 10) / 10;
}

/**
 * Nota da cidade (0 a 100). Pesos: cancelamento 25, tempo de entrega 20, nota dos clientes 20,
 * clientes que voltam 15, crescimento 10, meta do mês 10. Sem meta ou sem avaliação, a parte fica neutra.
 */
export function cityHealth(m: CityMetrics, goal?: { pace: number | null }): CityHealth {
  if (m.orders < CITY_MIN_ORDERS) return { score: null, label: "Poucos pedidos", tone: null, reasons: [] };
  const reasons: string[] = [];
  const cancel = cancelPct(m);
  const pCancel = scale(cancel, 5, 15);
  if (pCancel < 1) reasons.push(`Cancelamento de ${String(cancel).replace(".", ",")}% (bom é até 5%)`);
  const pTime = m.avg_delivery_min == null ? 0.5 : scale(m.avg_delivery_min, 40, 70);
  if (m.avg_delivery_min != null && pTime < 1) reasons.push(`Entrega em ${m.avg_delivery_min} min em média (bom é até 40)`);
  const pRating = m.rating == null ? 0.5 : scale(m.rating, 4.5, 3.5);
  if (m.rating != null && pRating < 1) reasons.push(`Nota ${String(m.rating).replace(".", ",")} dos clientes (bom é 4,5 ou mais)`);
  const rep = repeatPct(m);
  const pRepeat = scale(rep, 30, 0);
  if (pRepeat < 1) reasons.push(`${rep}% dos clientes pediram mais de uma vez (bom é 30% ou mais)`);
  const g = growthPct(m.sold_cents, m.prev_sold_cents);
  const pGrowth = g == null ? 1 : scale(g, 0, -20);
  if (g != null && g < 0) reasons.push(`Vendas caíram ${Math.abs(g)}% contra o período anterior`);
  const pace = goal?.pace ?? null;
  const pGoal = pace == null ? 1 : scale(pace, 100, 60);
  if (pace != null && pace < 100) reasons.push(`Meta do mês no ritmo de ${pace}%`);
  const score = Math.round(pCancel * 25 + pTime * 20 + pRating * 20 + pRepeat * 15 + pGrowth * 10 + pGoal * 10);
  const level = score >= 75 ? { label: "Boa", tone: "ok" as const } : score >= 50 ? { label: "Atenção", tone: "warn" as const } : { label: "Precisa de cuidado", tone: "bad" as const };
  return { score, ...level, reasons };
}

/**
 * Meta do mês: quanto já foi (%), quanto devia ter ido até hoje se fosse no mesmo ritmo (pace, 100 = em dia)
 * e a previsão de fechamento seguindo o ritmo atual.
 */
export function goalPace(soldMonthCents: number, goalCents: number | null, today: Date) {
  if (!goalCents || goalCents <= 0) return null;
  const day = today.getDate();
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const expected = (goalCents * day) / daysInMonth;
  return {
    pct: Math.round((soldMonthCents / goalCents) * 100),
    pace: Math.round((soldMonthCents / expected) * 100),
    projected_cents: Math.round((soldMonthCents / day) * daysInMonth),
  };
}

export const CITY_PERIODS = [
  ["7d", "7 dias"], ["30d", "30 dias"], ["mes", "Este mês"], ["mes_passado", "Mês passado"], ["90d", "90 dias"], ["ano", "Este ano"],
] as const;
export type CityPeriod = (typeof CITY_PERIODS)[number][0];

/** O período dentro de uma frase: "12 novos em 30 dias", "12 novos no mês passado". */
export const CITY_PERIOD_IN: Record<CityPeriod, string> = {
  "7d": "em 7 dias", "30d": "em 30 dias", mes: "neste mês", mes_passado: "no mês passado", "90d": "em 90 dias", ano: "neste ano",
};
export const isCityPeriod = (v: unknown): v is CityPeriod => CITY_PERIODS.some(([k]) => k === v);

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Período pronto -> datas (from e to inclusivas, no calendário local). */
export function cityPeriodRange(period: CityPeriod, today: Date): { from: string; to: string } {
  const y = today.getFullYear();
  const m = today.getMonth();
  const back = (n: number) => new Date(y, m, today.getDate() - n);
  switch (period) {
    case "7d": return { from: iso(back(6)), to: iso(today) };
    case "30d": return { from: iso(back(29)), to: iso(today) };
    case "90d": return { from: iso(back(89)), to: iso(today) };
    case "mes": return { from: iso(new Date(y, m, 1)), to: iso(today) };
    case "mes_passado": return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
    case "ano": return { from: iso(new Date(y, 0, 1)), to: iso(today) };
  }
}

/** Passos para abrir a cidade: quanto falta, em %. */
export function checklistProgress(items: { done: boolean }[]): number {
  return items.length ? Math.round((items.filter((i) => i.done).length / items.length) * 100) : 0;
}
