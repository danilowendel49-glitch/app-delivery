"use client";

// Na gaveta da encomenda ou da corrida: fotos do item (coleta e entrega) e a conversa cliente x entregador, só leitura.
// Serve para a central resolver reclamação ("não chegou", "veio diferente") vendo a prova e o que foi combinado.
import { useEffect, useState } from "react";
import { realtimeTopic } from "@app/shared";
import { getSupabase } from "@/lib/supabase";

type Msg = { id: number; sender_role: "cliente" | "entregador"; body: string; created_at: string };
type Detail = { kind: string; pickup_photo: string | null; dropoff_photo: string | null };
const time = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export function RideEvidence({ rideId }: { rideId: string }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [urls, setUrls] = useState<{ coleta?: string; entrega?: string }>({});
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    const db = getSupabase();
    void db.rpc("ride_detail", { ride: rideId }).then(async ({ data }) => {
      if (!active || !data) return;
      const d = data as unknown as Detail;
      setDetail(d);
      const paths = [d.pickup_photo, d.dropoff_photo].filter((x): x is string => !!x);
      if (!paths.length) return;
      const { data: signed } = await db.storage.from("ride-photos").createSignedUrls(paths, 600);
      const byPath = Object.fromEntries((signed ?? []).map((x) => [x.path, x.signedUrl]));
      if (active) setUrls({ coleta: d.pickup_photo ? byPath[d.pickup_photo] : undefined, entrega: d.dropoff_photo ? byPath[d.dropoff_photo] : undefined });
    });
    void db.from("ride_messages").select("id, sender_role, body, created_at").eq("ride_id", rideId).order("created_at").limit(300)
      .then(({ data }) => { if (active) setMsgs((data as Msg[] | null) ?? []); });
    return () => { active = false; };
  }, [rideId, version]);

  useEffect(() => {
    const db = getSupabase();
    const channel = db.channel(realtimeTopic(`central-conversa-corrida-${rideId}`))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "ride_messages", filter: `ride_id=eq.${rideId}` }, () => setVersion((v) => v + 1))
      .subscribe();
    return () => { void db.removeChannel(channel); };
  }, [rideId]);

  const moto = detail?.kind === "moto";
  const who = { cliente: moto ? "Passageiro" : "Cliente", entregador: moto ? "Piloto" : "Entregador" };
  return (
    <>
      {detail && !moto && (detail.pickup_photo || detail.dropoff_photo) ? (
        <section className="card stack" aria-label="Fotos do item">
          <h2>Fotos do item</h2>
          <div className="form-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
            {(["coleta", "entrega"] as const).map((k) => (
              <figure key={k} className="stack" style={{ margin: 0 }}>
                {urls[k] ? <a href={urls[k]} target="_blank" rel="noreferrer"><img src={urls[k]} alt={`Foto na ${k}`} style={{ width: "100%", aspectRatio: "1", objectFit: "cover", borderRadius: 12 }} /></a>
                  : <div className="muted" style={{ aspectRatio: "1", borderRadius: 12, border: "1px dashed var(--line)", display: "grid", placeItems: "center" }}>sem foto</div>}
                <figcaption className="muted">Na {k}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      ) : null}
      {msgs ? (
        <section className="card chat-log" aria-label="Conversa">
          <div className="row"><h2>Conversa</h2><span className="muted small-up">só leitura</span></div>
          {msgs.length === 0 ? <p className="muted">Ninguém conversou ainda.</p> : (
            <ul className="chat-lines">
              {msgs.map((m) => (
                <li key={m.id} className={`chat-line ${m.sender_role}`}>
                  <span className="who">{who[m.sender_role]} · {time.format(new Date(m.created_at))}</span>
                  <span className="body">{m.body}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </>
  );
}
