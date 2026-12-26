// Bloqueio de entregador com direito de defesa: motivos, decisões e textos que o entregador e a central leem.
// Os motivos e decisões precisam ser os mesmos da migração 20261226170000_bloqueio_com_defesa.sql.

export const CASE_REASONS = [
  ["fraude", "Fraude ou golpe no pagamento"],
  ["roubo", "Pedido ou dinheiro desviado"],
  ["agressao", "Agressão, ameaça ou assédio"],
  ["nao_entregou", "Pedido não entregue"],
  ["atrasos", "Atrasos repetidos"],
  ["abandono", "Aceita e abandona pedidos"],
  ["conduta", "Falta de respeito com cliente ou loja"],
  ["transito", "Direção perigosa"],
  ["documentos", "Documento vencido ou irregular"],
  ["outro", "Outro motivo"],
] as const;
export type CaseReason = (typeof CASE_REASONS)[number][0];

/** Casos graves: o franqueado pode parar o entregador na hora, antes da decisão. */
export const GRAVE_REASONS: readonly CaseReason[] = ["fraude", "roubo", "agressao"];
export const isGraveReason = (r: string) => (GRAVE_REASONS as readonly string[]).includes(r);

export const CASE_DECISIONS = [
  ["arquivado", "Arquivar (sem punição)"],
  ["advertencia", "Advertência escrita"],
  ["suspensao", "Suspensão por dias"],
  ["desligamento", "Desligamento"],
] as const;
export type CaseDecision = (typeof CASE_DECISIONS)[number][0];

export type PartnerCase = {
  id: string; reason: CaseReason; reason_label: string; grave: boolean; details: string;
  order_id: string | null; order_number: number | null; evidence: string[];
  opened_at: string; defense_due: string; defense_open: boolean;
  held: boolean; held_at: string | null; hold_note: string | null;
  defense: string | null; defense_evidence: string[]; defense_at: string | null;
  decision: CaseDecision | null; decision_note: string | null; suspend_days: number | null; suspend_until: string | null;
  decided_at: string | null; can_decide: boolean;
  status: "aguardando_defesa" | "para_decidir" | "decidido";
  partner_name?: string | null; opened_by_name?: string | null; decided_by_name?: string | null;
};

const when = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const caseDateText = (iso: string) => when.format(new Date(iso)).replace(",", " às");

/** Frase curta do momento do caso, para o entregador. */
export function caseStatusText(c: Pick<PartnerCase, "status" | "decision" | "defense_at" | "defense_due" | "held" | "suspend_days" | "suspend_until">, now = Date.now()): string {
  if (c.status === "decidido") {
    switch (c.decision) {
      case "arquivado": return "Arquivado, sem punição";
      case "advertencia": return "Advertência";
      case "suspensao": return c.suspend_until && new Date(c.suspend_until).getTime() > now
        ? `Suspenso até ${caseDateText(c.suspend_until)}` : `Suspensão de ${c.suspend_days} dia(s) já cumprida`;
      default: return "Cadastro desligado";
    }
  }
  const held = c.held ? "Parado até a decisão. " : "";
  if (c.defense_at) return `${held}Defesa enviada. Esperando a decisão do franqueado`;
  if (new Date(c.defense_due).getTime() < now) return `${held}O prazo da defesa acabou. Esperando a decisão`;
  return `${held}Mande sua defesa até ${caseDateText(c.defense_due)}`;
}
