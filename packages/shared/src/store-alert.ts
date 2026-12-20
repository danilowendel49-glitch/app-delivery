/**
 * Aviso de pedido novo para a loja (briefing, seção 5.2).
 * O alerta sonoro e visual repete a cada 15 segundos até a loja aceitar.
 * Depois de 1 minuto sobe o primeiro nível, depois de 2 o segundo e depois de 3 o gestor é avisado.
 */
export const STORE_ALERT_REPEAT_SECONDS = 15;

export type StoreAlertLevel = 0 | 1 | 2 | 3;

export function storeAlertLevel(waitingSeconds: number): StoreAlertLevel {
  if (!(waitingSeconds >= 60)) return 0;
  if (waitingSeconds < 120) return 1;
  if (waitingSeconds < 180) return 2;
  return 3;
}

/** Texto curto que a loja vê no pedido que ainda não aceitou. */
export function storeAlertText(waitingSeconds: number): string {
  switch (storeAlertLevel(waitingSeconds)) {
    case 0: return "Pedido novo: aceite ou recuse";
    case 1: return "Esperando há mais de 1 minuto";
    case 2: return "Esperando há mais de 2 minutos";
    default: return "Mais de 3 minutos: a central foi avisada";
  }
}
