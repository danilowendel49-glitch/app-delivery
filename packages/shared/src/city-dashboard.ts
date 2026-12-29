import { elapsedText } from "./store-prep";
// Regras do dashboard da cidade: comparação com o período anterior, nomes dos pontos do gráfico,
// pico do mapa de calor e as recomendações "O que fazer agora" (no estilo das Insights do Uber Eats Manager).
// Tudo puro, sem banco, para dar para testar.
import { plural } from "./plural";

export type DashPeriod = "hoje" | "7d" | "mes" | "ano";

export type DashPoint = {
  at: string; sold: number; orders: number; commission: number;
  prev_sold: number; prev_orders: number; prev_commission: number; future: boolean;
};

export type DashTrend = { pct: number | null; dir: "up" | "down" | "flat" | "new" | "none"; text: string };

/** Variação contra o período anterior, em % inteiro. Sem base anterior: "novo" (ou nada, se os dois forem zero). */
export function dashTrend(cur: number, prev: number): DashTrend {
  if (!prev) return cur ? { pct: null, dir: "new", text: "novo" } : { pct: null, dir: "none", text: "—" };
  const pct = Math.round(((cur - prev) / prev) * 100);
  // Base muito pequena: "11 vezes" se entende, "+1033%" não
  if (pct >= 400) return { pct, dir: "up", text: `${Math.round(cur / prev)}x` };
  if (pct === 0) return { pct: 0, dir: "flat", text: "igual" };
  return { pct, dir: pct > 0 ? "up" : "down", text: `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%` };
}

const DOW = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MON = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

/** Nome curto do ponto no eixo e o nome completo na dica. `at` vem do banco já no horário de Brasília. */
export function dashPointLabel(at: string, period: DashPeriod): { axis: string; tip: string } {
  const [date, time = "00:00"] = at.split("T");
  const [y, m, d] = date!.split("-").map(Number) as [number, number, number];
  const hour = Number(time.slice(0, 2));
  if (period === "hoje") return { axis: `${hour}h`, tip: `${hour}h às ${hour + 1}h` };
  if (period === "ano") return { axis: MON[m - 1]!, tip: `${MON[m - 1]} de ${y}` };
  const dow = DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
  const dd = String(d).padStart(2, "0"), mm = String(m).padStart(2, "0");
  return period === "7d" ? { axis: dow, tip: `${dow}, ${dd}/${mm}` } : { axis: String(d), tip: `${dow}, ${dd}/${mm}` };
}

/** Texto do período anterior que aparece ao lado da variação. */
export const DASH_PREV_LABEL: Record<DashPeriod, string> = {
  hoje: "mesmo dia da semana passada",
  "7d": "7 dias antes",
  mes: "mês passado",
  ano: "12 meses antes",
};

/** Dia (0 = segunda) e hora com mais pedidos no mapa de calor. Null se não houver pedido. */
export function heatPeak(heat: number[][]): { day: number; hour: number; orders: number } | null {
  let best: { day: number; hour: number; orders: number } | null = null;
  heat.forEach((row, day) => row.forEach((v, hour) => { if (v > 0 && (!best || v > best.orders)) best = { day, hour, orders: v }; }));
  return best;
}

export const WEEKDAYS_MON = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
export const WEEKDAYS_MON_LONG = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];

export type DashInsight = {
  id: string;
  tone: "good" | "warn" | "bad" | "info";
  title: string;
  text: string;
  /** Tela do painel da cidade que resolve */
  href?: string;
  cta?: string;
};

export type InsightInput = {
  soldCents: number; prevSoldCents: number;
  cancelled: number; orders: number;
  topCanceller: { name: string; cents: number } | null;
  avgAcceptMin: number | null; avgDeliveryMin: number | null;
  partnersOnline: number; partnersFree: number; partnersTotal: number;
  storesOpen: number; storesTotal: number;
  liveOpen: number; oldestOpenMin: number | null;
  ratingLow: number;
  customersTotal: number; customersNew: number;
  heat: number[][];
  /** Hora agora em Brasília (0–23) e dia da semana (0 = segunda) */
  nowHour: number; nowDay: number;
  brl: (cents: number) => string;
};

/**
 * Até 4 recomendações, da mais urgente para a mais tranquila. Cada uma diz o que aconteceu,
 * por que importa e leva para a tela que resolve. Os limites seguem os da "Saúde da operação":
 * loja aceita em até 3 min, entrega em até 40 min, cancelamento até 5%.
 */
export function cityInsights(i: InsightInput): DashInsight[] {
  const out: (DashInsight & { rank: number })[] = [];
  const total = i.orders + i.cancelled;
  const cancelRate = total ? Math.round((i.cancelled / total) * 100) : 0;

  if (i.liveOpen > 0 && i.partnersOnline === 0) {
    out.push({ rank: 0, id: "sem-entregador", tone: "bad", title: "Pedido aberto e nenhum entregador online",
      text: `${plural(i.liveOpen, "pedido está", "pedidos estão")} em andamento sem ninguém para levar. Chame os entregadores desligados ou ligue o bônus por entrega.`,
      href: "/cidade/monitoramento/ferramentas", cta: "Chamar entregadores" });
  }
  if (i.oldestOpenMin != null && i.oldestOpenMin >= 50) {
    out.push({ rank: 1, id: "pedido-antigo", tone: "bad", title: `Tem pedido aberto há ${elapsedText(i.oldestOpenMin)}`,
      text: "É o mais antigo em andamento na cidade. Veja se a loja ou o entregador precisam de ajuda.",
      href: "/cidade", cta: "Ver na central" });
  }
  // Pico de amanhã/hoje com poucos entregadores: olha a próxima hora forte do dia
  const row = i.heat[i.nowDay] ?? [];
  const next = row.map((v, h) => ({ v, h })).filter((x) => x.h > i.nowHour && x.h <= i.nowHour + 3).sort((a, b) => b.v - a.v)[0];
  const maxRow = Math.max(0, ...row);
  if (next && next.v > 0 && next.v >= maxRow * 0.6 && i.partnersOnline < Math.max(2, Math.ceil(next.v / 4))) {
    out.push({ rank: 2, id: "pico-chegando", tone: "warn", title: `Pico às ${next.h}h e ${plural(i.partnersOnline, "entregador online", "entregadores online")}`,
      text: `Nas últimas 4 semanas, ${WEEKDAYS_MON_LONG[i.nowDay]} às ${next.h}h é um dos horários com mais pedidos. Avise os entregadores antes.`,
      href: "/cidade/pico", cta: "Abrir horários de pico" });
  }
  if (cancelRate > 5 && i.cancelled >= 2) {
    out.push({ rank: 3, id: "cancelamento", tone: "warn", title: `${cancelRate}% dos pedidos cancelados`,
      text: i.topCanceller ? `Quem mais cancelou foi ${i.topCanceller.name} (${i.brl(i.topCanceller.cents)}). Vale uma conversa com a loja.` : "Acima dos 5% recomendados. Veja os motivos abaixo.",
      href: "/cidade/lojas", cta: "Ver lojas" });
  }
  if (i.avgAcceptMin != null && i.avgAcceptMin > 3) {
    out.push({ rank: 4, id: "aceite-lento", tone: "warn", title: `Lojas demoram ${String(i.avgAcceptMin).replace(".", ",")} min para aceitar`,
      text: "O ideal é até 3 min. Cliente esperando a loja aceitar é o que mais gera cancelamento.",
      href: "/cidade/saude", cta: "Ver saúde das lojas" });
  }
  if (i.avgDeliveryMin != null && i.avgDeliveryMin > 40) {
    out.push({ rank: 5, id: "entrega-lenta", tone: "warn", title: `Entrega média de ${i.avgDeliveryMin} min`,
      text: "Passou dos 40 min. Veja no mapa se falta entregador em algum bairro.", href: "/cidade/mapa", cta: "Abrir mapa" });
  }
  if (i.ratingLow > 0) {
    out.push({ rank: 6, id: "notas-baixas", tone: "warn", title: `${plural(i.ratingLow, "avaliação baixa", "avaliações baixas")} no período`,
      text: "Nota 1 ou 2. Responder rápido ajuda a recuperar o cliente.", href: "/cidade/avaliacoes", cta: "Ver avaliações" });
  }
  if (i.storesTotal > 0 && i.storesOpen < i.storesTotal / 2 && i.nowHour >= 18 && i.nowHour <= 22) {
    out.push({ rank: 7, id: "lojas-fechadas", tone: "info", title: `Só ${i.storesOpen} de ${i.storesTotal} lojas abertas`,
      text: "No horário da janta, menos lojas abertas é menos venda para a cidade.", href: "/cidade/lojas", cta: "Ver lojas" });
  }
  const t = dashTrend(i.soldCents, i.prevSoldCents);
  if (t.dir === "up" && (t.pct ?? 0) >= 10) {
    out.push({ rank: 8, id: "vendas-subindo", tone: "good", title: `Vendas ${t.text} no período`,
      text: `A cidade vendeu ${i.brl(i.soldCents)}, contra ${i.brl(i.prevSoldCents)} antes. Continue com o que está funcionando.` });
  } else if (t.dir === "down" && (t.pct ?? 0) <= -10) {
    out.push({ rank: 3.5, id: "vendas-caindo", tone: "warn", title: `Vendas ${t.text} no período`,
      text: `Foram ${i.brl(i.soldCents)}, contra ${i.brl(i.prevSoldCents)} antes. Uma promoção da cidade pode ajudar.`,
      href: "/cidade/marketing", cta: "Criar promoção" });
  }
  if (i.customersTotal > 0 && i.customersNew / i.customersTotal >= 0.3) {
    out.push({ rank: 9, id: "clientes-novos", tone: "good", title: `${plural(i.customersNew, "cliente novo", "clientes novos")}`,
      text: `${Math.round((i.customersNew / i.customersTotal) * 100)}% de quem comprou foi a primeira vez. Um cupom de volta ajuda a fazer voltar.`,
      href: "/cidade/fidelidade", cta: "Ver fidelidade" });
  }
  if (out.length === 0) {
    out.push({ rank: 10, id: "tudo-certo", tone: "good", title: "Tudo em dia na cidade",
      text: "Nenhum número fora do normal agora. As recomendações aparecem aqui quando algo pedir atenção." });
  }
  return out.sort((a, b) => a.rank - b.rank).slice(0, 4).map((x) => ({ id: x.id, tone: x.tone, title: x.title, text: x.text, href: x.href, cta: x.cta }));
}
