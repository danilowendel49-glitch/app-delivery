"use client";

import { everyWhileVisible } from "@/lib/poll";
import { Loading } from "@/components/ui";
import { rideEventText, rideStatusLabel, type RideKind } from "@app/shared";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Track = {
  expired?: boolean; kind: RideKind; arrived: boolean; number: number; mode: "enviar" | "buscar"; status: string; pickup: string | null; dropoff: string | null;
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
    const stopPoll = everyWhileVisible(load, 20_000);
    return () => { active = false; stopPoll(); };
  }, [token]);
  return (
    <main style={{ maxWidth: 520, margin: "0 auto", padding: 20, display: "grid", gap: 14 }}>
      <p className="muted m-0 fw-bold">[MARCA]</p>
      {data === undefined ? <Loading label="Carregando…" />
        : data === null ? <div className="card"><h1 className="h1">Link não encontrado</h1><p className="muted">Confira se o link veio inteiro na mensagem.</p></div>
        : data.expired ? <div className="card"><h1 className="h1">Este link já venceu</h1><p className="muted">O acompanhamento fica aberto até 12 horas depois do fim.</p></div>
        : <Body t={data} />}
    </main>
  );
}

/** Quem abre o link não é o passageiro: "Você pediu ajuda" vira "O passageiro pediu ajuda". */
const publicEvent = (e: Track["events"][number], kind: RideKind) => {
  const text = rideEventText(e, kind);
  return text === "Você pediu ajuda à central" ? "O passageiro pediu ajuda à central" : text === "Você cancelou" ? "Cancelada por quem pediu" : text;
};

function Body({ t }: { t: Track }) {
  const moto = t.kind === "moto";
  const active = t.status !== "finalizada" && t.status !== "cancelada";
  const maps = t.partner?.lat != null && t.partner?.lng != null ? `https://www.google.com/maps?q=${t.partner.lat},${t.partner.lng}` : null;
  return (
    <>
      <div className="card d-grid gap-4">
        <p className="muted m-0">{t.contact ? `Olá, ${t.contact}. ` : ""}{moto ? "Corrida de mototáxi" : "Encomenda"} #{t.number}{t.description ? ` · ${t.description}` : ""}</p>
        <h1 className="h1">{rideStatusLabel(t.status, t.kind, t.arrived)}</h1>
        <p className="muted m-0">De {t.pickup ?? "—"} para {t.dropoff ?? "—"}</p>
        {!active ? null : moto ? <p className="m-0">Quem mandou este link quer que você acompanhe a viagem. A tela atualiza sozinha.</p> : <p className="m-0">Tenha o código de 4 números em mãos: o entregador pede na hora de entregar.</p>}
      </div>
      {t.partner ? (
        <div className="card d-grid gap-4">
          <strong>{moto ? "Piloto" : "Entregador"}: {t.partner.name}</strong>
          <span className="muted">{[t.partner.vehicle_model, t.partner.plate].filter(Boolean).join(" · ") || "Moto"}</span>
          {maps ? <a className="btn" href={maps} target="_blank" rel="noreferrer">Ver onde ele está agora no mapa</a> : null}
        </div>
      ) : null}
      <div className="card d-grid gap-4">
        <strong>Linha do tempo</strong>
        {t.events.map((e, i) => (
          <div key={i} style={{ display: "flex", gap: 10 }}><span className="muted" style={{ width: 44 }}>{hm.format(new Date(e.at))}</span><span>{publicEvent(e, t.kind)}</span></div>
        ))}
      </div>
    </>
  );
}
