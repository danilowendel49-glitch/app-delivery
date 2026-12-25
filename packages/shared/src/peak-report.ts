// Resumo do pico: o que o gestor lê quando o movimento baixa (decisão do Danilo, 25/12).
// Os números vêm de city_peak_reports; aqui fica só a leitura em português e as dicas para o próximo pico.

export type PeakSummary = {
  orders: number; delivered: number; late: number; cancelled: number; avg_minutes: number | null;
  sales_cents: number; partners: number; parcels: number; rides: number; rides_cancelled: number;
  late_stores: { name: string; late: number }[];
  cancel_reasons: { reason: string; n: number }[];
  actions: Partial<Record<"bonus_pico_ligado" | "chamar_entregadores" | "entrega_curta_desfeita" | "avisar_atrasados", number>>;
};

const times = (n: number) => (n === 1 ? "1 vez" : `${n} vezes`);

/** Parte dos entregues que chegou depois da previsão, de 0 a 100 */
export function peakLatePercent(s: Pick<PeakSummary, "delivered" | "late">): number {
  return s.delivered > 0 ? Math.round((s.late / s.delivered) * 100) : 0;
}

/** O que o gestor fez durante o pico, em frases curtas */
export function peakActionsText(a: PeakSummary["actions"]): string[] {
  const out: string[] = [];
  if (a.bonus_pico_ligado) out.push(`Ligou o bônus na hora ${times(a.bonus_pico_ligado)}`);
  if (a.chamar_entregadores) out.push(`Chamou os entregadores desligados ${times(a.chamar_entregadores)}`);
  if (a.entrega_curta_desfeita) out.push(`Voltou a entrega ao normal ${times(a.entrega_curta_desfeita)}`);
  if (a.avisar_atrasados) out.push(`Avisou os clientes atrasados ${times(a.avisar_atrasados)}`);
  return out;
}

/** Dicas para o próximo pico, a partir do que travou neste */
export function peakTips(s: PeakSummary, opts: { hadWindow: boolean }): string[] {
  const tips: string[] = [];
  const late = peakLatePercent(s);
  if (!opts.hadWindow && s.orders >= 10) tips.push("Esse pico não tinha horário cadastrado. Cadastre esse dia e hora para os entregadores saberem antes.");
  if (late >= 20 && !s.actions.bonus_pico_ligado) tips.push("Muitos atrasos sem bônus ligado. No próximo, ligue o bônus por 1 hora logo no começo.");
  if (late >= 20 && !s.actions.chamar_entregadores) tips.push("Chame os entregadores desligados assim que faltar gente.");
  if (s.late_stores[0] && s.late_stores[0].late >= 3) tips.push(`${s.late_stores[0].name} teve ${s.late_stores[0].late} atrasos. Vale conversar com a loja sobre o tempo de preparo no pico.`);
  if (s.orders > 0 && s.cancelled / s.orders >= 0.1) tips.push("Mais de 1 em cada 10 pedidos foi cancelado. Veja os motivos abaixo.");
  return tips;
}
