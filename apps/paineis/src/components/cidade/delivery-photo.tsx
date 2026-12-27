"use client";

// Na gaveta do pedido de comida: a foto que o entregador tirou na entrega (prova quando não houve código
// ou o cliente não atendeu). Serve para a central confirmar a entrega e resolver "não chegou".
import { Loading } from "@/components/ui";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type State = { required: boolean; required_if_absent: boolean; photo: string | null; taken_at: string | null };
const time = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export function useOrderDeliveryPhoto(orderId: string, version = 0) {
  const [state, setState] = useState<State | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const db = getSupabase();
    void db.rpc("order_delivery_photo", { order_id: orderId }).then(async ({ data }) => {
      if (!active || !data) return;
      const d = data as unknown as State;
      setState(d);
      if (!d.photo) return setUrl(null);
      const { data: signed } = await db.storage.from("delivery-photos").createSignedUrl(d.photo, 600);
      if (active) setUrl(signed?.signedUrl ?? null);
    });
    return () => { active = false; };
  }, [orderId, version]);
  return { state, url };
}

export function DeliveryPhoto({ state, url }: { state: State | null; url: string | null }) {
  if (!state?.photo) return null;
  return (
    <section className="card stack" aria-label="Foto da entrega">
      <div className="row"><h2>Foto da entrega</h2>{state.taken_at ? <span className="muted small-up">{time.format(new Date(state.taken_at))}</span> : null}</div>
      {url ? (
        <a href={url} target="_blank" rel="noreferrer">
          <img src={url} alt="Foto do pedido entregue" style={{ width: "100%", maxWidth: 320, aspectRatio: "1", objectFit: "cover", borderRadius: 12 }} />
        </a>
      ) : <Loading kind="block" label="Carregando a foto…" />}
    </section>
  );
}
