"use client";

import { ORDER_STATUS_LABEL, formatBRL, type OrderStatus } from "@app/shared";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Row = { id: string; number: number; status: OrderStatus; total_cents: number; created_at: string; stores: { name: string } | null };

const dateFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

/** Últimos pedidos que o banco libera para quem está logado. */
export function OrdersTable() {
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    getSupabase()
      .from("orders")
      .select("id, number, status, total_cents, created_at, stores(name)")
      .order("created_at", { ascending: false })
      .limit(20)
      .then(({ data }) => setRows(data ?? []));
  }, []);

  if (!rows) return <p className="muted">Carregando pedidos…</p>;
  if (rows.length === 0) return <p className="muted">Nenhum pedido ainda.</p>;
  return (
    <table className="table">
      <thead><tr><th>Pedido</th><th>Loja</th><th>Situação</th><th>Total</th><th>Quando</th></tr></thead>
      <tbody>
        {rows.map((o) => (
          <tr key={o.id}>
            <td>#{o.number}</td><td>{o.stores?.name}</td><td>{ORDER_STATUS_LABEL[o.status]}</td>
            <td>{formatBRL(o.total_cents)}</td><td>{dateFmt.format(new Date(o.created_at))}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
