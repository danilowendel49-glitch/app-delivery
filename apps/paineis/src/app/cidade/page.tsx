"use client";

import { useEffect, useState } from "react";
import { AreaGate } from "@/components/area-gate";
import { OrdersTable } from "@/components/orders-table";
import { getSupabase } from "@/lib/supabase";

export default function Page() {
  return (
    <AreaGate title="Painel da cidade" roles={["cidade_admin", "cidade_operador", "rede_admin"]}>
      {() => <CityArea />}
    </AreaGate>
  );
}

function CityArea() {
  const [data, setData] = useState<{ cities: string; stores: number; partners: number; orders: number } | null>(null);
  useEffect(() => {
    const db = getSupabase();
    Promise.all([
      db.from("cities").select("name, state"),
      db.from("stores").select("id", { count: "exact", head: true }),
      db.from("partners").select("id", { count: "exact", head: true }),
      db.from("orders").select("id", { count: "exact", head: true }),
    ]).then(([c, s, p, o]) =>
      setData({
        cities: (c.data ?? []).map((x) => `${x.name} · ${x.state}`).join(", "),
        stores: s.count ?? 0,
        partners: p.count ?? 0,
        orders: o.count ?? 0,
      }),
    );
  }, []);

  if (!data) return <p className="muted">Carregando…</p>;
  return (
    <>
      <p className="muted">{data.cities}. Central de pedidos, repasses e aprovações entram na etapa 8.</p>
      <div className="kpis">
        <div className="card kpi"><p>Lojas</p><strong>{data.stores}</strong></div>
        <div className="card kpi"><p>Entregadores</p><strong>{data.partners}</strong></div>
        <div className="card kpi"><p>Pedidos</p><strong>{data.orders}</strong></div>
      </div>
      <OrdersTable />
    </>
  );
}
