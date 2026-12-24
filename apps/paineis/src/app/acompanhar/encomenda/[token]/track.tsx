"use client";

import { rideStatusLabel } from "@app/shared";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Track = {
  expired?: boolean; number: number; mode: "enviar" | "buscar"; status: string; pickup: string | null; dropoff: string | null;
  description: string | null; contact: string | null;
  partner: { name: string; vehicle_model: string | null; plate: string | null; lat: number | null; lng: number | null } | null;
  events: { status: string; note: string | null; at: string }[];
};
const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export function RideTrackPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<Track | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    const load = () => getSupabase(null).rpc("track_ride", { token }).then(({ data: d }) => { if (active) setData((d as unknown as Track | null) ?? null); });
    load();
    const t = setInterval(load, 20_000);
    return () => { active = false; clearInterval(t); };
  }, [token]);
  return (
    <main style={{ maxWidth: 520, margin: "0 auto", padding: 20, display: "grid", gap: 14 }}>
      <p className="muted" style={{ margin: 0, fontWeight: 700 }}>[MARCA]</p>
      {data === undefined ? <p className="muted">Carregando a encomenda…</p>
        : data === null ? <div className="card"><h1 className="h1">Link não encontrado</h1><p className="muted">Confira se o link veio inteiro na mensagem.</p></div>
        : data.expired ? <div className="card"><h1 className="h1">Este link já venceu</h1><p className="muted">O acompanhamento fica aberto até 12 horas depois da entrega.</p></div>
        : <Body t={data} />}
    </main>
  );
}

function Body({ t }: { t: Track }) {
  const maps = t.partner?.lat != null && t.partner?.lng != null ? `https://www.google.com/maps?q=${t.partner.lat},${t.partner.lng}` : null;
  return (
    <>
      <div className="card" style={{ display: "grid", gap: 6 }}>
        <p className="muted" style={{ margin: 0 }}>{t.contact ? `Olá, ${t.contact}. ` : ""}Encomenda #{t.number}{t.description ? ` · ${t.description}` : ""}</p>
        <h1 className="h1">{rideStatusLabel(t.status)}</h1>
        <p className="muted" style={{ margin: 0 }}>De {t.pickup ?? "—"} para {t.dropoff ?? "—"}</p>
        {t.status !== "finalizada" && t.status !== "cancelada" ? <p style={{ margin: 0 }}>Tenha o código de 4 números em mãos: o entregador pede na hora de entregar.</p> : null}
      </div>
      {t.partner ? (
        <div className="card" style={{ display: "grid", gap: 4 }}>
          <strong>Entregador: {t.partner.name}</strong>
          <span className="muted">{[t.partner.vehicle_model, t.partner.plate].filter(Boolean).join(" · ") || "Moto"}</span>
          {maps ? <a href={maps} target="_blank" rel="noreferrer">Ver onde ele está agora no mapa</a> : null}
        </div>
      ) : null}
      <div className="card" style={{ display: "grid", gap: 6 }}>
        <strong>Linha do tempo</strong>
        {t.events.map((e, i) => (
          <div key={i} style={{ display: "flex", gap: 10 }}><span className="muted" style={{ width: 44 }}>{hm.format(new Date(e.at))}</span><span>{e.note ?? rideStatusLabel(e.status)}</span></div>
        ))}
      </div>
    </>
  );
}
