"use client";

// Mapa da cidade: lojas, entregadores online ou em entrega e o destino dos pedidos em andamento.
import { useEffect, useMemo, useState } from "react";
import { MapLegend, PointsMap, type MapPoint } from "@/components/points-map";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";

type CityMap = {
  stores: { id: string; name: string; lat: number; lng: number; open: boolean }[];
  partners: { id: string; name: string; lat: number; lng: number; online: boolean; updated_at: string | null; active_orders: number; on_shift: boolean }[];
  orders: { id: string; number: number; status: string; store: string; partner_id: string | null; lat: number; lng: number; waiting_partner: boolean }[];
};
const ORDER_STATUS: Record<string, string> = { aceito: "aceito pela loja", em_preparo: "em preparo", pronto: "pronto", coletado: "a caminho" };
const COLORS = { store: "#1B1B1F", closed: "#A1A1AA", free: "#1FA971", busy: "#2563EB", order: "#E8461A", waiting: "#D92D20" };
const ago = (iso: string | null, now: number) => {
  if (!iso) return "sem posição recente";
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  return min < 1 ? "posição de agora" : min < 60 ? `posição de ${min} min atrás` : "posição de mais de 1 hora atrás";
};

export function CityMapPage() {
  const { city } = useCity();
  const [data, setData] = useState<CityMap | null>(null);
  const [now, setNow] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState({ stores: true, partners: true, orders: true });

  useEffect(() => {
    let active = true;
    const load = () => getSupabase().rpc("city_map", { city: city.id }).then(({ data: d, error: err }) => {
      if (!active) return;
      setNow(Date.now());
      if (err) setError(err.message); else { setData(d as unknown as CityMap); setError(null); }
    });
    void load();
    const t = setInterval(load, 15_000);
    return () => { active = false; clearInterval(t); };
  }, [city.id]);

  const points = useMemo<MapPoint[]>(() => !data ? [] : [
    ...(show.stores ? data.stores.map((s) => ({ id: `s${s.id}`, lat: s.lat, lng: s.lng, color: s.open ? COLORS.store : COLORS.closed, label: s.name, detail: s.open ? "Loja aberta" : "Loja fechada" })) : []),
    ...(show.orders ? data.orders.map((o) => ({ id: `o${o.id}`, lat: o.lat, lng: o.lng, color: o.waiting_partner ? COLORS.waiting : COLORS.order, label: `Pedido #${o.number}`,
      detail: `${o.store} · ${ORDER_STATUS[o.status] ?? o.status}${o.waiting_partner ? " · sem entregador" : ""}` })) : []),
    ...(show.partners ? data.partners.map((p) => ({ id: `p${p.id}`, lat: p.lat, lng: p.lng, big: true, color: p.active_orders > 0 ? COLORS.busy : COLORS.free, label: p.name,
      detail: `${p.active_orders > 0 ? `${p.active_orders} ${p.active_orders === 1 ? "entrega" : "entregas"} em andamento` : "livre"}${p.on_shift ? "" : " · fora da escala"} · ${ago(p.updated_at, now)}` })) : []),
  ], [data, show, now]);

  const free = data?.partners.filter((p) => p.active_orders === 0).length ?? 0;
  const waiting = data?.orders.filter((o) => o.waiting_partner).length ?? 0;
  return (
    <>
      <div className="row">
        <div><p className="muted">{city.name} · atualiza a cada 15 segundos</p><h1 className="h1">Mapa</h1></div>
        <div className="row-left">
          {([["stores", "Lojas"], ["partners", "Entregadores"], ["orders", "Pedidos"]] as const).map(([k, text]) => (
            <label key={k} className="check"><input type="checkbox" checked={show[k]} onChange={(e) => setShow({ ...show, [k]: e.target.checked })} />{text}</label>
          ))}
        </div>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {!data ? <p className="muted">Carregando o mapa…</p> : (
        <>
          <div className="kpis">
            <div className="card kpi"><p>Entregadores no mapa</p><strong>{data.partners.length}</strong><p>{free} livres agora</p></div>
            <div className="card kpi"><p>Pedidos de entrega em andamento</p><strong>{data.orders.length}</strong><p>{waiting ? `${waiting} sem entregador` : "todos com entregador ou ainda na loja"}</p></div>
            <div className="card kpi"><p>Lojas abertas</p><strong>{data.stores.filter((s) => s.open).length}</strong><p>de {data.stores.length} com endereço no mapa</p></div>
          </div>
          <MapLegend items={[[COLORS.free, "Entregador livre"], [COLORS.busy, "Entregador em entrega"], [COLORS.order, "Destino do pedido"], [COLORS.waiting, "Pedido sem entregador"], [COLORS.store, "Loja aberta"], [COLORS.closed, "Loja fechada"]]} />
          <PointsMap points={points} height={520} label={`Mapa de ${city.name}`} />
          <table className="table" style={{ marginTop: 16 }} aria-label="Entregadores no mapa">
            <thead><tr><th>Entregador</th><th>Situação</th><th>Escala</th><th>Posição</th></tr></thead>
            <tbody>
              {data.partners.length === 0 ? <tr><td colSpan={4} className="muted">Nenhum entregador online com posição agora.</td></tr> : null}
              {data.partners.map((p) => (
                <tr key={p.id}><td><strong>{p.name}</strong></td>
                  <td>{p.active_orders > 0 ? `${p.active_orders} ${p.active_orders === 1 ? "entrega" : "entregas"} em andamento` : "Livre"}{p.online ? "" : " · offline"}</td>
                  <td>{p.on_shift ? "Pode receber pedido" : "Fora da escala deste horário"}</td><td>{ago(p.updated_at, now)}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
