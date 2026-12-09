"use client";

import { useEffect, useState } from "react";
import { AreaGate } from "@/components/area-gate";
import { getSupabase } from "@/lib/supabase";

const STATUS: Record<string, string> = { implantacao: "Em implantação", ativa: "Ativa", pausada: "Pausada" };

export default function Page() {
  return (
    <AreaGate title="Painel da rede" roles={["rede_admin"]}>
      {() => <NetworkArea />}
    </AreaGate>
  );
}

function NetworkArea() {
  const [rows, setRows] = useState<{ id: string; name: string; state: string; status: string; stores: number }[] | null>(null);
  useEffect(() => {
    getSupabase()
      .from("cities")
      .select("id, name, state, status, stores(count)")
      .order("name")
      .then(({ data }) =>
        setRows((data ?? []).map((c) => ({ id: c.id, name: c.name, state: c.state, status: c.status, stores: c.stores[0]?.count ?? 0 }))),
      );
  }, []);

  if (!rows) return <p className="muted">Carregando…</p>;
  return (
    <>
      <p className="muted">Venda de franquias e royalties entram na fase 3.</p>
      <table className="table">
        <thead><tr><th>Cidade</th><th>Situação</th><th>Lojas</th></tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id}><td>{c.name} · {c.state}</td><td>{STATUS[c.status] ?? c.status}</td><td>{c.stores}</td></tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
