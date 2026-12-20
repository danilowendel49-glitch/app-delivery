"use client";

import { STORE_ALERT_REPEAT_SECONDS, formatBRL, type OrderStatus, type PaymentMethod } from "@app/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";

export type StoreOrder = {
  id: string; number: number; status: OrderStatus; type: "entrega" | "retirada"; payment_method: PaymentMethod;
  subtotal_cents: number; delivery_fee_cents: number; discount_cents: number; total_cents: number;
  change_for_cents: number | null; notes: string | null; created_at: string; customer_id: string; city_id: string; store_id: string;
  address_snapshot: { street?: string; number?: string; complement?: string; reference?: string; neighborhood?: string } | null;
  order_items: { id: string; quantity: number; unit_price_cents: number; total_cents: number; product_snapshot: { name?: string; notes?: string | null }; options_snapshot: { name: string }[]; products?: { is_drink: boolean } | null }[];
  order_events: { id: number; status: OrderStatus; at: string; note: string | null }[];
  coupons: { code: string } | null;
  source: string; has_drink: boolean;
};

const SELECT = `id, number, status, type, payment_method, subtotal_cents, delivery_fee_cents, discount_cents, total_cents,
  change_for_cents, notes, created_at, customer_id, city_id, store_id, address_snapshot, source, has_drink,
  order_items(id, quantity, unit_price_cents, total_cents, product_snapshot, options_snapshot, products(is_drink)),
  order_events(id, status, at, note), coupons(code)`;

/** Colunas do painel (protótipo 3-painel-loja/Main). */
export const COLUMNS = [
  { key: "novos", label: "Novos", statuses: ["enviado_loja"] },
  { key: "prep", label: "Em preparo", statuses: ["aceito", "em_preparo"] },
  { key: "pronto", label: "Prontos", statuses: ["pronto"] },
  { key: "rota", label: "Em rota", statuses: ["coletado"] },
  { key: "feito", label: "Entregues", statuses: ["entregue"] },
] as const satisfies readonly { key: string; label: string; statuses: readonly OrderStatus[] }[];
export type ColumnKey = (typeof COLUMNS)[number]["key"];

export const columnOf = (s: OrderStatus): ColumnKey | null =>
  COLUMNS.find((c) => (c.statuses as readonly OrderStatus[]).includes(s))?.key ?? null;

export const STATUS_STYLE: Record<string, { label: string; fg: string; bg: string }> = {
  novos: { label: "Novo", fg: "#C2410C", bg: "#FFF1EB" },
  prep: { label: "Em preparo", fg: "#B45309", bg: "#FEF3C7" },
  pronto: { label: "Pronto", fg: "#0369A1", bg: "#E0F2FE" },
  rota: { label: "Em rota", fg: "#7C3AED", bg: "#EDE9FE" },
  feito: { label: "Entregue", fg: "#15803D", bg: "#DCFCE7" },
  cancelado: { label: "Cancelado", fg: "#991B1B", bg: "#FEE2E2" },
};
export const styleOf = (s: OrderStatus) => STATUS_STYLE[columnOf(s) ?? "cancelado"];

/** O que a loja precisa saber do pagamento: cobrar ou não. */
export function paymentText(o: Pick<StoreOrder, "payment_method" | "total_cents" | "change_for_cents">) {
  switch (o.payment_method) {
    case "pix_online": return { short: "✓ Pix pago", long: "✓ Pix pago no app · nada a cobrar", paid: true };
    case "cartao_online": return { short: "✓ Cartão pago", long: "✓ Cartão pago no app · nada a cobrar", paid: true };
    case "cartao_entrega": return { short: "$ Maquininha", long: `Cobrar ${formatBRL(o.total_cents)} na maquininha`, paid: false };
    case "pix_loja": return { short: "✓ Pix na loja", long: "✓ Pix pago direto à loja · nada a cobrar", paid: true };
    default: return {
      short: "$ Dinheiro",
      long: `Cobrar ${formatBRL(o.total_cents)} em dinheiro` +
        (o.change_for_cents ? ` · troco para ${formatBRL(o.change_for_cents)} (${formatBRL(o.change_for_cents - o.total_cents)})` : " · sem troco"),
      paid: false,
    };
  }
}

export const itemsSummary = (o: StoreOrder) => o.order_items.map((i) => `${i.quantity}× ${i.product_snapshot?.name ?? "Item"}`).join(", ");
export const minutesSince = (iso: string, now: number) => Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));

/** Início do dia de hoje em Goiás (UTC-3, sem horário de verão). */
export function startOfTodaySP(now = new Date()) {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return new Date(`${d}T00:00:00-03:00`).toISOString();
}

/**
 * Pedidos de hoje da loja + os ainda abertos de ontem. Atualiza sozinho (canal ao vivo),
 * com conferência a cada 20 s caso a internet da loja oscile.
 */
export function useStoreOrders(storeId: string) {
  const [state, setState] = useState<{ storeId: string; list: StoreOrder[] } | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let active = true;
    const since = new Date(Date.now() - 36 * 3600_000).toISOString();
    getSupabase().from("orders").select(SELECT).eq("store_id", storeId)
      .not("status", "in", "(criado,aguardando_pagamento)")
      .gte("created_at", since).order("created_at", { ascending: false }).limit(200)
      .then(({ data }) => {
        if (!active || !data) return;
        const today = startOfTodaySP();
        // Hoje inteiro; de ontem, só o que ainda está em andamento
        const open = (o: StoreOrder) => columnOf(o.status) !== null && columnOf(o.status) !== "feito";
        setState({ storeId, list: (data as unknown as StoreOrder[]).filter((o) => o.created_at >= today || open(o)) });
      });
    return () => {
      active = false;
    };
  }, [storeId, version]);

  useEffect(() => {
    const sb = getSupabase();
    const channel = sb.channel(`loja-${storeId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `store_id=eq.${storeId}` }, reload)
      .subscribe();
    const timer = setInterval(reload, 20_000);
    return () => {
      clearInterval(timer);
      void sb.removeChannel(channel);
    };
  }, [storeId, reload]);

  return { orders: state?.storeId === storeId ? state.list : null, reload };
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
