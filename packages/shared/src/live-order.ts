import type { OrderStatus, OrderType } from "./order-status";
import { orderEtaWindow, orderTracking, type TrackingStageKey } from "./tracking";

/**
 * Pedido ao vivo fora do app: a "Atividade ao Vivo" do iPhone (ilha dinâmica e tela de bloqueio)
 * e o aviso do pedido que se atualiza no lugar no Android.
 *
 * O que aparece lá é montado aqui, já em texto pronto, porque a tela da ilha roda fora do app e não
 * deve fazer conta de hora nem de fuso. O banco monta o mesmo texto em app.order_live_props
 * (supabase/migrations/20261223500000_pedido_ao_vivo.sql) para as atualizações que chegam com o app
 * fechado. Mudou aqui, mude lá (o teste 79 do banco confere os mesmos casos do teste deste arquivo).
 *
 * Não leva endereço, telefone nem código de entrega: a tela de bloqueio aparece para quem pegar o celular.
 */
export type LiveOrderProps = {
  orderId: string;
  number: number;
  store: string;
  /** Etapa atual, curta: "Preparando", "Saiu para entrega". */
  title: string;
  /** Uma frase sobre o que acontece agora. */
  detail: string;
  /** "20:10 – 20:20", "20:30" (agendado) ou "" quando não cabe previsão. */
  eta: string;
  /** Rótulo da previsão: "Chega entre", "Retire entre" ou "Agendado". */
  etaLabel: string;
  /** Etapa atual contando de 1, e total de etapas. */
  step: number;
  steps: number;
  /** Nome do símbolo do iPhone (SF Symbols) da etapa. */
  icon: string;
  /** Pedido acabou (entregue, retirado ou cancelado): a ilha mostra o fim e some sozinha. */
  done: boolean;
  cancelled: boolean;
};

export type LiveOrderInput = {
  id: string;
  number: number;
  status: OrderStatus;
  type: OrderType;
  store_name: string;
  partner_at_customer_at?: string | null;
  scheduled_for?: string | null;
  created_at: string;
  /** Quando a loja aceitou (evento "aceito"). */
  accepted_at?: string | null;
  /** Minutos de preparo da loja. */
  prep_minutes?: number | null;
  /** Quando ficou pronto e quando o entregador pegou (eventos "pronto" e "coletado"): a previsão anda junto. */
  ready_at?: string | null;
  picked_up_at?: string | null;
};

const ICON: Record<TrackingStageKey, string> = {
  recebido: "bag.fill",
  preparando: "flame.fill",
  pronto: "checkmark.circle.fill",
  saiu: "scooter",
  na_porta: "house.fill",
  entregue: "checkmark.seal.fill",
};

const CANCELLED: OrderStatus[] = ["cancelado_cliente", "cancelado_loja", "cancelado_sistema", "recusado"];

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

/**
 * Mesma previsão da tela do pedido (orderEtaWindow): aceite (ou criação) + preparo + 10 a 20 min de entrega
 * (0 a 5 na retirada); depois de pronto conta da hora do pronto, e depois da coleta, 5 a 15 min da coleta.
 */
export function liveOrderEta(o: Pick<LiveOrderInput, "type" | "status" | "scheduled_for" | "created_at" | "accepted_at" | "prep_minutes" | "ready_at" | "picked_up_at">): string {
  if (o.scheduled_for) return hm.format(new Date(o.scheduled_for));
  const w = orderEtaWindow({
    type: o.type, status: o.status, prepMinutes: o.prep_minutes ?? 30,
    acceptedAt: o.accepted_at ?? o.created_at, readyAt: o.ready_at ?? null, pickedUpAt: o.picked_up_at ?? null,
  });
  return `${hm.format(w.from)} – ${hm.format(w.to)}`;
}

/** Dá para mostrar este pedido ao vivo? (da chegada na loja até o fim) */
export function liveOrderShows(status: OrderStatus): boolean {
  return status !== "criado" && status !== "aguardando_pagamento" && status !== "agendado";
}

export function liveOrderProps(o: LiveOrderInput): LiveOrderProps {
  const base = { orderId: o.id, number: o.number, store: o.store_name };
  if (CANCELLED.includes(o.status)) {
    return {
      ...base, title: o.status === "recusado" ? "Pedido recusado" : "Pedido cancelado",
      detail: "Abra o app para ver o motivo.", eta: "", etaLabel: "", step: 0, steps: 0,
      icon: "xmark.circle.fill", done: true, cancelled: true,
    };
  }
  const t = orderTracking(o);
  const stage = t.stages[t.current];
  const done = o.status === "entregue";
  return {
    ...base,
    title: stage?.label ?? "Pedido recebido",
    detail: t.now,
    // A previsão é a mesma da tela do pedido: anda quando o pedido fica pronto e quando sai para entrega
    eta: done ? "" : liveOrderEta(o),
    etaLabel: done ? "" : o.scheduled_for ? "Agendado" : o.type === "entrega" ? "Chega entre" : "Retire entre",
    step: Math.max(t.current, 0) + 1,
    steps: t.stages.length,
    icon: stage ? ICON[stage.key] : "bag.fill",
    done,
    cancelled: false,
  };
}
