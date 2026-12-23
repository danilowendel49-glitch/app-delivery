"use client";
import { realtimeTopic } from "@app/shared";

// Central lê as conversas do pedido (loja e cliente, entregador e cliente, loja e entregador).
// Só leitura: a central resolve reclamação vendo o que foi combinado, sem escrever por aqui.
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Msg = { id: number; channel: Channel; sender_role: "loja" | "cliente" | "entregador"; body: string; created_at: string };
type Channel = "loja_cliente" | "entregador_cliente" | "loja_entregador";

const CHANNELS: [Channel, string][] = [["loja_cliente", "Loja e cliente"], ["entregador_cliente", "Entregador e cliente"], ["loja_entregador", "Loja e entregador"]];
const WHO: Record<Msg["sender_role"], string> = { loja: "Loja", cliente: "Cliente", entregador: "Entregador" };
const time = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export function OrderChatLog({ orderId }: { orderId: string }) {
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [tab, setTab] = useState<Channel | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    getSupabase().from("order_messages").select("id, channel, sender_role, body, created_at")
      .eq("order_id", orderId).order("created_at").limit(500)
      .then(({ data }) => { if (active) setMsgs((data as Msg[] | null) ?? []); });
    return () => { active = false; };
  }, [orderId, version]);

  useEffect(() => {
    const db = getSupabase();
    const channel = db.channel(realtimeTopic(`central-chat-${orderId}`))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "order_messages", filter: `order_id=eq.${orderId}` }, () => setVersion((v) => v + 1))
      .subscribe();
    return () => { void db.removeChannel(channel); };
  }, [orderId]);

  if (!msgs) return null;
  const counts = Object.fromEntries(CHANNELS.map(([k]) => [k, msgs.filter((m) => m.channel === k).length])) as Record<Channel, number>;
  const current = tab ?? CHANNELS.find(([k]) => counts[k] > 0)?.[0] ?? "loja_cliente";
  const list = msgs.filter((m) => m.channel === current);

  return (
    <section className="card chat-log" aria-label="Conversas do pedido">
      <div className="row"><h2>Conversas do pedido</h2><span className="muted small-up">só leitura</span></div>
      {msgs.length === 0 ? <p className="muted">Ninguém conversou neste pedido.</p> : (
        <>
          <div className="seg">
            {CHANNELS.map(([k, label]) => (
              <button key={k} className={current === k ? "on" : ""} onClick={() => setTab(k)}>{label}{counts[k] ? ` · ${counts[k]}` : ""}</button>
            ))}
          </div>
          {list.length === 0 ? <p className="muted">Sem mensagens nesta conversa.</p> : (
            <ul className="chat-lines">
              {list.map((m) => (
                <li key={m.id} className={`chat-line ${m.sender_role}`}>
                  <span className="who">{WHO[m.sender_role]} · {time.format(new Date(m.created_at))}</span>
                  <span className="body">{m.body}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
