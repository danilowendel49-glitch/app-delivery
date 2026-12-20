/**
 * Motivos prontos de cancelamento (Danilo, 20/12: lista pré-definida).
 * O texto escolhido é gravado no pedido e o cliente vê. "Outro motivo" abre um campo para escrever.
 */
export const OTHER_CANCEL_REASON = "Outro motivo";

/** A loja recusa ou cancela. */
export const STORE_CANCEL_REASONS = [
  "Produto em falta",
  "Loja muito cheia",
  "Loja fechando",
  "Fora da área de entrega",
  "Cliente pediu para cancelar",
  OTHER_CANCEL_REASON,
] as const;

/** A central cancela. */
export const CITY_CANCEL_REASONS = [
  "Cliente desistiu",
  "Endereço errado ou não encontrado",
  "Cliente não atendeu",
  "Produto em falta na loja",
  "Loja não conseguiu atender",
  "Sem entregador disponível",
  "Pedido duplicado",
  OTHER_CANCEL_REASON,
] as const;

/** Texto final do motivo: o da lista, ou o que foi escrito em "Outro motivo". Vazio = ainda não dá para cancelar. */
export function cancelReasonText(choice: string, other: string): string {
  return choice === OTHER_CANCEL_REASON ? other.trim() : choice.trim();
}
