"use client";

import { ORDER_ISSUES_SELECT, type ItemSnapshotExtras, STORE_ALERT_REPEAT_SECONDS, STORE_COLUMNS, storeArrivedAt, storeColumnOf, storePaymentText, type OrderIssue, type OrderStatus, type PaymentMethod, type StoreColumnKey, listenLive, liveTopic, type LiveStatus } from "@app/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";

export type StoreOrder = {
  id: string; number: number; status: OrderStatus; type: "entrega" | "retirada"; payment_method: PaymentMethod;
  subtotal_cents: number; delivery_fee_cents: number; discount_cents: number; cashback_used_cents: number; total_cents: number;
  change_for_cents: number | null; notes: string | null; created_at: string; scheduled_for: string | null; customer_id: string; city_id: string; store_id: string;
  address_snapshot: { street?: string; number?: string; complement?: string; reference?: string; neighborhood?: string } | null;
  order_items: { id: string; quantity: number; unit_price_cents: number; total_cents: number; product_snapshot: { name?: string; notes?: string | null } & ItemSnapshotExtras; options_snapshot: { name: string }[]; products?: { is_drink: boolean } | null }[];
  order_events: { id: number; status: OrderStatus; at: string; note: string | null }[];
  coupons: { code: string } | null;
  source: string; has_drink: boolean; own_delivery: boolean; delivery_code_required: boolean; order_issues: OrderIssue[];
  dispatch_started_at?: string | null;
  /** Última vez que a loja pediu pressa (o servidor espera 5 min para aceitar outra) */
  rush_at?: string | null;
  /** Entregador do app que pegou o pedido (só primeiro nome) e quando marcou "Cheguei na loja" */
  courier?: { name: string; vehicle: string; atStoreAt: string | null } | null;
};

const SELECT = `id, number, status, type, payment_method, subtotal_cents, delivery_fee_cents, discount_cents, cashback_used_cents, total_cents,
  change_for_cents, notes, created_at, scheduled_for, customer_id, city_id, store_id, address_snapshot, source, has_drink, own_delivery, delivery_code_required, dispatch_started_at, rush_at,
  order_items(id, quantity, unit_price_cents, total_cents, product_snapshot, options_snapshot, products(is_drink)),
  order_events(id, status, at, note), coupons(code), ${ORDER_ISSUES_SELECT}`;

/** Colunas do painel (protótipo 3-painel-loja/Main). As regras ficam em packages/shared, iguais às do app do celular. */
export const COLUMNS = STORE_COLUMNS;
export type ColumnKey = StoreColumnKey;
export const columnOf = storeColumnOf;

export const STATUS_STYLE: Record<string, { label: string; fg: string; bg: string }> = {
  novos: { label: "Novo", fg: "#C2410C", bg: "#FFF1EB" },
  prep: { label: "Em preparo", fg: "#B45309", bg: "#FEF3C7" },
  pronto: { label: "Pronto", fg: "#0369A1", bg: "#E0F2FE" },
  rota: { label: "Em rota", fg: "#7C3AED", bg: "#EDE9FE" },
  feito: { label: "Entregue", fg: "#15803D", bg: "#DCFCE7" },
  cancelado: { label: "Cancelado", fg: "#991B1B", bg: "#FEE2E2" },
};
export const styleOf = (s: OrderStatus) => STATUS_STYLE[columnOf(s) ?? "cancelado"];

export const paymentText = storePaymentText;

export const itemsSummary = (o: StoreOrder) => o.order_items.map((i) => `${i.quantity}× ${i.product_snapshot?.name ?? "Item"}`).join(", ");
/** Minutos desde que o pedido chegou à loja (o agendado chega perto da hora marcada, não na compra). */
export const minutesWaiting = (o: StoreOrder, now: number) => minutesSince(storeArrivedAt(o), now);
export const minutesSince = (iso: string, now: number) => Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));

/** Início do dia de hoje em Goiás (UTC-3, sem horário de verão). */
export function startOfTodaySP(now = new Date()) {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return new Date(`${d}T00:00:00-03:00`).toISOString();
}

/**
 * Pedidos de hoje da loja + os ainda abertos de ontem. Atualiza sozinho (aviso ao vivo do banco),
 * com conferência a cada 60 s (20 s se o aviso cair).
 */
export function useStoreOrders(storeId: string) {
  const [state, setState] = useState<{ storeId: string; list: StoreOrder[]; scheduled: StoreOrder[] } | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let active = true;
    const since = new Date(Date.now() - 36 * 3600_000).toISOString();
    const sb = getSupabase();
    Promise.all([sb.from("orders").select(SELECT).eq("store_id", storeId)
      .not("status", "in", "(criado,aguardando_pagamento)")
      // Agendado entra pela hora marcada: pode ter sido comprado dias antes
      .or(`created_at.gte.${since},scheduled_for.gte.${since}`).order("created_at", { ascending: false }).limit(200),
      sb.rpc("store_order_couriers", { store: storeId })])
      .then(([{ data }, { data: couriers }]) => {
        if (!active || !data) return;
        const byOrder = new Map((couriers ?? []).map((c) => [c.order_id, { name: c.partner_name, vehicle: c.vehicle, atStoreAt: c.at_store_at }]));
        const today = startOfTodaySP();
        // Hoje inteiro; de ontem, só o que ainda está em andamento
        const open = (o: StoreOrder) => columnOf(o.status) !== null && columnOf(o.status) !== "feito";
        const all = (data as unknown as StoreOrder[]).map((o) => ({ ...o, courier: byOrder.get(o.id) ?? null }));
        setState({
          storeId,
          list: all.filter((o) => o.status !== "agendado" && (storeArrivedAt(o) >= today || open(o))),
          scheduled: all.filter((o) => o.status === "agendado" && o.scheduled_for)
            .sort((a, b) => (a.scheduled_for! < b.scheduled_for! ? -1 : 1)),
        });
      });
    return () => {
      active = false;
    };
  }, [storeId, version]);

  // Aviso do banco quando um pedido da loja muda (junta o que vem em 1 s) + conferência:
  // a cada 60 s com o aviso ligado, a cada 20 s se ele cair (internet da loja oscilando)
  useEffect(() => {
    const sb = getSupabase();
    let live: LiveStatus = "desligado";
    let last = Date.now();
    let soon: ReturnType<typeof setTimeout> | null = null;
    const reloadSoon = () => {
      if (soon) return;
      soon = setTimeout(() => { soon = null; last = Date.now(); reload(); }, 1000);
    };
    const stop = listenLive(sb, liveTopic.store(storeId), reloadSoon, (s) => {
      // Voltou a ligar depois de cair: confere na hora o que pode ter passado
      if (s === "ligado" && live === "desligado" && Date.now() - last > 5000) reloadSoon();
      live = s;
    });
    const timer = setInterval(() => {
      if (Date.now() - last < (live === "ligado" ? 59_000 : 19_000)) return;
      last = Date.now();
      reload();
    }, 10_000);
    return () => {
      clearInterval(timer);
      if (soon) clearTimeout(soon);
      stop();
    };
  }, [storeId, reload]);

  const mine = state?.storeId === storeId ? state : null;
  return { orders: mine?.list ?? null, scheduled: mine?.scheduled ?? [], reload };
}

/**
 * Alerta sonoro enquanto houver pedido novo esperando: repete a cada 15 segundos até a loja aceitar ou recusar. O navegador só deixa tocar som
 * depois de um clique na página: por isso o botão "Ativar som".
 */
export function useNewOrderAlarm(ringing: boolean) {
  const ctxRef = useRef<AudioContext | null>(null);
  const [enabled, setEnabled] = useState(false);

  const enable = useCallback(() => {
    ctxRef.current ??= new AudioContext();
    void ctxRef.current.resume().then(() => setEnabled(ctxRef.current?.state === "running"));
  }, []);

  useEffect(() => {
    if (!ringing || !enabled) return;
    const beep = () => {
      const ctx = ctxRef.current;
      if (!ctx) return;
      [0, 0.25].forEach((delay) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, ctx.currentTime + delay);
        gain.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + delay + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + 0.2);
        osc.connect(gain).connect(ctx.destination);
        osc.start(ctx.currentTime + delay);
        osc.stop(ctx.currentTime + delay + 0.22);
      });
    };
    beep();
    const t = setInterval(beep, STORE_ALERT_REPEAT_SECONDS * 1000);
    return () => clearInterval(t);
  }, [ringing, enabled]);

  return { enabled, enable };
}
