// Várias entregas de uma vez (pedido do Danilo, 22/12): no pico o entregador sai com 3, 4, até 5 pedidos.
// Aqui fica a ordem sugerida das paradas (lojas primeiro, depois clientes pelo mais perto),
// o link do Google Maps com todas as paradas e o resumo do que cobrar.
import { formatBRL } from "./money";
import type { PaymentMethod } from "./order-status";
import { routeStep } from "./partner";

export type Point = { lat: number; lng: number };

export type BatchOrder = {
  id: string;
  number: number;
  status: string;
  partner_at_store_at: string | null;
  partner_at_customer_at: string | null;
  store_id: string;
  store_name: string;
  store_address: string | null;
  store_point: Point | null;
  customer_name: string | null;
  street: string | null;
  neighborhood: string | null;
  complement: string | null;
  reference: string | null;
  dest_point: Point | null;
  payment_method: PaymentMethod;
  total_cents: number;
  change_for_cents: number | null;
  partner_amount_cents: number | null;
  /** Falso quando a regra da cidade dispensa o código neste pedido. */
  delivery_code_required?: boolean;
};

export type PickupStop = {
  store_id: string;
  store_name: string;
  store_address: string | null;
  point: Point | null;
  orders: BatchOrder[];
  /** Já marcou "Cheguei na loja" em todos os pedidos desta loja */
  arrived: boolean;
  /** Pedidos desta loja que já dá para pegar (loja aceitou e está preparando ou pronto) */
  ready: BatchOrder[];
};

export type RoutePlan = {
  pickups: PickupStop[];
  /** Todos os pedidos que ainda vão ao cliente, na ordem de entrega (os que faltam pegar ficam marcados) */
  deliveries: BatchOrder[];
};

/** Distância em km entre dois pontos (em linha reta). */
export function kmBetween(a: Point, b: Point): number {
  const r = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Ordena pelo "mais perto do ponto anterior". Quem não tem ponto vai para o fim, na ordem que veio. */
function nearestFirst<T>(items: T[], start: Point | null, pointOf: (t: T) => Point | null): T[] {
  const left = items.flatMap((item) => { const pt = pointOf(item); return pt ? [{ item, pt }] : []; });
  const without = items.filter((i) => !pointOf(i));
  if (!start) return [...left.map((x) => x.item), ...without];
  const out: T[] = [];
  let here = start;
  while (left.length) {
    let best = 0;
    left.forEach((x, i) => { if (kmBetween(here, x.pt) < kmBetween(here, left[best]!.pt)) best = i; });
    const [next] = left.splice(best, 1);
    out.push(next!.item);
    here = next!.pt;
  }
  return [...out, ...without];
}

/** Aplica a ordem que o entregador escolheu (setas). Pedido novo, que não estava na lista, vai para o fim. */
function applyManual(list: BatchOrder[], manual: string[] | undefined): BatchOrder[] {
  if (!manual?.length) return list;
  const pos = new Map(manual.map((id, i) => [id, i]));
  return [...list].sort((a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9));
}

/** Pode tocar em "Peguei" (o banco confere de novo). */
export function canPickup(o: Pick<BatchOrder, "status">): boolean {
  return o.status === "em_preparo" || o.status === "pronto";
}

/**
 * Plano da rota: primeiro as lojas que faltam (mais perto primeiro, juntando pedidos da mesma loja),
 * depois os clientes pelo mais perto a partir da última loja. Se o entregador mudou a ordem dos
 * clientes com as setas, vale a ordem dele.
 */
export function planRoute(orders: BatchOrder[], start: Point | null, manualDeliveryOrder?: string[]): RoutePlan {
  const open = orders.filter((o) => routeStep(o) < 4 && !o.status.startsWith("cancelado") && o.status !== "recusado");
  const toPick = open.filter((o) => routeStep(o) <= 1);

  const byStore = new Map<string, PickupStop>();
  for (const o of toPick) {
    const stop = byStore.get(o.store_id) ?? {
      store_id: o.store_id, store_name: o.store_name, store_address: o.store_address, point: o.store_point,
      orders: [], arrived: true, ready: [],
    };
    stop.orders.push(o);
    if (!o.partner_at_store_at) stop.arrived = false;
    if (canPickup(o)) stop.ready.push(o);
    byStore.set(o.store_id, stop);
  }
  const pickups = nearestFirst([...byStore.values()], start, (s) => s.point);

  const lastStore = pickups[pickups.length - 1]?.point ?? null;
  const from = lastStore ?? start;
  const auto = nearestFirst(open, from, (o) => o.dest_point);
  return { pickups, deliveries: applyManual(auto, manualDeliveryOrder) };
}

/** Sobe (-1) ou desce (+1) um cliente na ordem de entrega. Devolve a lista de ids nova. */
export function moveStop(ids: string[], id: string, dir: -1 | 1): string[] {
  const i = ids.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return ids;
  const out = [...ids];
  out[i] = ids[j]!;
  out[j] = id;
  return out;
}

export type MapStop = { point: Point | null; query: string };

/**
 * Link do Google Maps com todas as paradas, saindo de onde o entregador está.
 * O Google aceita até 9 paradas no meio do caminho; passando disso, abre só as 10 primeiras.
 */
export function multiStopMapsLink(stops: MapStop[]): string | null {
  const list = stops.slice(0, 10);
  if (!list.length) return null;
  const enc = (s: MapStop) => s.point ? `${s.point.lat},${s.point.lng}` : encodeURIComponent(s.query);
  const dest = enc(list[list.length - 1]!);
  const way = list.slice(0, -1).map(enc).join("%7C");
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${dest}${way ? `&waypoints=${way}` : ""}`;
}

/** Paradas na ordem do plano: lojas que faltam e depois clientes. */
export function planStops(plan: RoutePlan, city: string): MapStop[] {
  const stores = plan.pickups.map((p) => ({ point: p.point, query: `${p.store_address ?? p.store_name}, ${city}` }));
  const clients = plan.deliveries.map((o) => ({
    point: o.dest_point,
    query: `${o.street ?? ""}, ${o.neighborhood ?? ""}, ${city}`,
  }));
  return [...stores, ...clients];
}

export type CollectSummary = { cash_cents: number; cash_orders: number; card_cents: number; card_orders: number; change_cents: number };

/** Quanto o entregador vai receber em mãos nas entregas que faltam, e quanto troco levar. */
export function collectSummary(orders: Pick<BatchOrder, "payment_method" | "total_cents" | "change_for_cents">[]): CollectSummary {
  const s: CollectSummary = { cash_cents: 0, cash_orders: 0, card_cents: 0, card_orders: 0, change_cents: 0 };
  for (const o of orders) {
    if (o.payment_method === "dinheiro_entrega") {
      s.cash_cents += o.total_cents;
      s.cash_orders++;
      if (o.change_for_cents && o.change_for_cents > o.total_cents) s.change_cents += o.change_for_cents - o.total_cents;
    } else if (o.payment_method === "cartao_entrega") {
      s.card_cents += o.total_cents;
      s.card_orders++;
    }
  }
  return s;
}

export function collectSummaryText(s: CollectSummary): string {
  const parts: string[] = [];
  if (s.cash_orders) parts.push(`${formatBRL(s.cash_cents)} em dinheiro (${s.cash_orders} ${s.cash_orders === 1 ? "pedido" : "pedidos"})`);
  if (s.card_orders) parts.push(`${formatBRL(s.card_cents)} na maquininha (${s.card_orders} ${s.card_orders === 1 ? "pedido" : "pedidos"})`);
  if (!parts.length) return "Tudo pago pelo app: não cobre nada";
  return `Cobrar ${parts.join(" e ")}${s.change_cents ? `. Leve ${formatBRL(s.change_cents)} de troco` : ""}`;
}
