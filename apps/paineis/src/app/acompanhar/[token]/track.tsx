"use client";

import { ORDER_STATUS_LABEL, orderTracking, scheduleText, type OrderStatus } from "@app/shared";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Track = {
  expired?: boolean; number: number; status: OrderStatus; type: "entrega" | "retirada"; created_at: string; scheduled_for: string | null;
  store: string; prep_minutes: number; customer: string | null; neighborhood: string | null; partner: string | null; items: number;
  events: { status: OrderStatus; at: string }[];
};

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const CANCELLED: OrderStatus[] = ["cancelado_cliente", "cancelado_loja", "cancelado_sistema", "recusado"];

export function TrackPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<Track | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    const load = () => getSupabase(null).rpc("track_order", { token }).then(({ data: d }) => { if (active) setData((d as unknown as Track | null) ?? null); });
    load();
    const t = setInterval(load, 20_000);
    return () => { active = false; clearInterval(t); };
  }, [token]);

  return (
    <main style={{ maxWidth: 520, margin: "0 auto", padding: 20, display: "grid", gap: 14 }}>
      <p className="muted" style={{ margin: 0, fontWeight: 700 }}>[MARCA]</p>
      {data === undefined ? <p className="muted">Carregando o pedido…</p>
        : data === null ? <div className="card"><h1 className="h1">Link não encontrado</h1><p className="muted">Confira se o link veio inteiro na mensagem.</p></div>
        : data.expired ? <div className="card"><h1 className="h1">Este link já venceu</h1><p className="muted">O acompanhamento fica aberto até 12 horas depois da entrega.</p></div>
        : <Body t={data} />}
    </main>
  );
}

function Body({ t }: { t: Track }) {
  const tracking = orderTracking({ status: t.status, type: t.type, partner_at_customer_at: null });
  const cancelled = CANCELLED.includes(t.status);
  const at = (s: OrderStatus) => t.events.find((e) => e.status === s)?.at;
  return (
    <>
      <div className="card" style={{ display: "grid", gap: 6 }}>
        <p className="muted" style={{ margin: 0 }}>{t.customer ? `Olá, ${t.customer}. ` : ""}Pedido #{t.number} · {t.store}</p>
        {cancelled ? <h1 className="h1">{ORDER_STATUS_LABEL[t.status]}</h1>
          : t.status === "entregue" ? <h1 className="h1">{t.type === "entrega" ? "Pedido entregue" : "Pedido retirado"}</h1>
          : t.status === "agendado" && t.scheduled_for ? <h1 className="h1">Agendado para {scheduleText(t.scheduled_for)}</h1>
          : t.status === "aguardando_pagamento" ? <h1 className="h1">Aguardando o pagamento</h1>
          : (
            <>
              <h1 className="h1">{tracking.stages[tracking.current]?.label ?? ORDER_STATUS_LABEL[t.status]}</h1>
              <p style={{ margin: 0 }}>{tracking.now}{tracking.next ? ` ${tracking.next}` : ""}</p>
            </>
          )}
        <p className="muted small-up" style={{ margin: 0 }}>
          {t.items} item(ns) · {t.type === "entrega" ? `entrega${t.neighborhood ? ` no bairro ${t.neighborhood}` : ""}` : "retirada na loja"}
          {t.partner && t.status === "coletado" ? ` · entregador: ${t.partner}` : ""}
        </p>
      </div>
      {!cancelled && tracking.current >= 0 ? (
        <ol className="card" style={{ listStyle: "none", margin: 0, display: "grid", gap: 10 }} aria-label="Etapas do pedido">
          {tracking.stages.map((st, i) => (
            <li key={st.key} style={{ display: "flex", gap: 10, alignItems: "center", opacity: i <= tracking.current ? 1 : 0.45 }}>
              <span aria-hidden style={{ width: 12, height: 12, borderRadius: 6, background: i <= tracking.current ? "#15803D" : "#C9C9D1" }} />
              <span style={{ flex: 1, fontWeight: i === tracking.current ? 800 : 500 }}>{st.label}{i === tracking.current ? " (agora)" : ""}</span>
            </li>
          ))}
        </ol>
      ) : null}
      <p className="muted small-up" style={{ margin: 0 }}>
        Pedido feito às {hm.format(new Date(t.created_at))}{at("entregue") ? ` e entregue às ${hm.format(new Date(at("entregue")!))}` : ""}. Esta página atualiza sozinha.
        Por segurança, o código de entrega e o endereço completo não aparecem aqui.
      </p>
    </>
  );
}
