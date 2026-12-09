"use client";

import { useEffect, useState } from "react";
import { AreaGate } from "@/components/area-gate";
import { OrdersTable } from "@/components/orders-table";
import { getSupabase } from "@/lib/supabase";
import type { Access } from "@/lib/use-access";

export default function Page() {
  return (
    <AreaGate title="Painel da loja" roles={["loja_dono", "loja_funcionario"]}>
      {(access) => <StoreArea access={access} />}
    </AreaGate>
  );
}

function StoreArea({ access }: { access: Access }) {
  const storeIds = access.roles.map((r) => r.store_id).filter((id): id is string => Boolean(id));
  const [stores, setStores] = useState<{ id: string; name: string; is_open: boolean }[]>([]);
  useEffect(() => {
    getSupabase().from("stores").select("id, name, is_open").in("id", storeIds).then(({ data }) => setStores(data ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeIds.join()]);

  return (
    <>
      <p className="muted">Cardápio na etapa 3; pedidos com alerta e impressão na etapa 6.</p>
      <div className="cards">
        {stores.map((s) => (
          <div key={s.id} className="card"><h2>{s.name}</h2><p>{s.is_open ? "Aberta" : "Fechada"}</p></div>
        ))}
      </div>
      <OrdersTable />
    </>
  );
}
