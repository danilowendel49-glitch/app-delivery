// Regras de tela do app do entregador (iguais no app e nos testes).
import { formatBRL } from "./money";
import type { PaymentMethod } from "./order-status";

/** "1,8 km" (ou "—" quando não sabemos a distância). */
export function formatKm(km: number | string | null | undefined): string {
  if (km === null || km === undefined || km === "") return "—";
  const n = Number(km);
  if (!Number.isFinite(n)) return "—";
  return `${n.toLocaleString("pt-BR", { minimumFractionDigits: n < 10 ? 1 : 0, maximumFractionDigits: 1 })} km`;
}

/** Minutos online: "45 min", "4h12". */
export function formatOnlineTime(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
}

/** O que o entregador faz com o pagamento ao chegar no cliente. */
export function collectInstruction(method: PaymentMethod, totalCents: number, changeForCents?: number | null, cardKind?: string | null): string {
  if (method === "pix_online" || method === "cartao_online") return "Pago pelo app: não cobre nada do cliente";
  if (method === "pix_loja") return "Já pago à loja por Pix: não cobre nada do cliente";
  if (method === "cartao_entrega") {
    const kind = cardKind === "credito" ? " no crédito" : cardKind === "debito" ? " no débito" : cardKind === "pix" ? " no Pix da maquininha" : "";
    return `Cobre ${formatBRL(totalCents)} na maquininha${kind}`;
  }
  if (changeForCents && changeForCents > totalCents) {
    return `Cobre ${formatBRL(totalCents)} em dinheiro. Troco para ${formatBRL(changeForCents)}: leve ${formatBRL(changeForCents - totalCents)}`;
  }
  return `Cobre ${formatBRL(totalCents)} em dinheiro`;
}

export type RouteOrder = {
  status: string;
  partner_at_store_at: string | null;
  partner_at_customer_at: string | null;
};

export const ROUTE_STEPS = [
  { title: "Indo para a loja", button: "Cheguei na loja" },
  { title: "Retire o pedido", button: "Peguei o pedido" },
  { title: "Indo para o cliente", button: "Cheguei no cliente" },
  { title: "Peça o código ao cliente", button: "Finalizar entrega" },
  { title: "Entrega concluída", button: "" },
] as const;

/** Em que passo da rota o entregador está (0 a 4), a partir do pedido. */
export function routeStep(o: RouteOrder): 0 | 1 | 2 | 3 | 4 {
  if (o.status === "entregue") return 4;
  if (o.status === "coletado") return o.partner_at_customer_at ? 3 : 2;
  return o.partner_at_store_at ? 1 : 0;
}

/** Progresso da meta, 0 a 100. */
export function goalPercent(done: number, target: number): number {
  if (target <= 0) return 100;
  return Math.min(100, Math.round((done / target) * 100));
}

/** Segundos que faltam para a oferta vencer. */
export function secondsLeft(expiresAt: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000));
}

/** Para onde vai o dinheiro em espécie recebido do cliente (regra da loja copiada no pedido). */
export function cashDestination(method: PaymentMethod, holder: string | null | undefined): string | null {
  if (method !== "dinheiro_entrega") return null;
  return holder === "operacao" ? "Este dinheiro fica com o franqueado: acerte com a central" : "Este dinheiro é da loja: deixe na loja depois da entrega (a central confere no caixa do dia)";
}

export type MapPoint = { lat: number; lng: number };
export type RouteMapView = {
  /** Para onde o entregador vai agora (loja até coletar, depois o cliente). */
  target: MapPoint | null; targetKind: "loja" | "cliente";
  /** Onde o entregador está (último sinal do GPS). */
  me: MapPoint | null;
  /** Distância em linha reta até o destino, em metros (null sem os dois pontos). */
  meters: number | null;
};

/**
 * O que o mapa da rota mostra em cada etapa: até coletar, a loja; depois, o cliente.
 * Quando o cliente liga a localização ao vivo, ela vale no lugar do endereço cadastrado.
 */
export function routeMapView(step: number, p: { here?: MapPoint | null; store?: MapPoint | null; dest?: MapPoint | null; live?: MapPoint | null }): RouteMapView {
  const toStore = step < 2;
  const target = toStore ? p.store ?? null : p.live ?? p.dest ?? null;
  const me = p.here ?? null;
  let meters: number | null = null;
  if (target && me) {
    const rad = Math.PI / 180, dLat = (target.lat - me.lat) * rad, dLng = (target.lng - me.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(me.lat * rad) * Math.cos(target.lat * rad) * Math.sin(dLng / 2) ** 2;
    meters = Math.round(6371000 * 2 * Math.asin(Math.sqrt(h)));
  }
  return { target, targetKind: toStore ? "loja" : "cliente", me, meters };
}
