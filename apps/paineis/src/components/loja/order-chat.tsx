"use client";

// Conversa do pedido no painel da loja (igual à do app da loja no celular): a loja fala com o cliente e,
// depois que há entregador, com o entregador. Ninguém vê telefone e a central da cidade pode ler.
// Mesma função do banco (send_order_message), com as mesmas regras de quando pode escrever.
import { chatChannelsFor, storeQuickReplies, isChatOpen, realtimeTopic, type ChatChannel, type ChatMessage, type OrderStatus } from "@app/shared";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

const time = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const WHO = { loja: "Você", cliente: "Cliente", entregador: "Entregador" } as const;

export function StoreOrderChat({ orderId, status, type = "entrega", launched = false }: { orderId: string; status: OrderStatus; type?: "entrega" | "retirada"; launched?: boolean }) {
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null);
  const [hasPartner, setHasPartner] = useState(false);
  const [tab, setTab] = useState<ChatChannel | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    const db = getSupabase();
    void Promise.all([
      db.from("order_messages").select("id, channel, sender_role, body, created_at").eq("order_id", orderId).order("created_at").limit(300),
      db.from("orders").select("partner_id").eq("id", orderId).maybeSingle(),
    ]).then(([m, o]) => {
      if (!active) return;
      setMsgs((m.data as ChatMessage[] | null) ?? []);
      setHasPartner(Boolean((o.data as { partner_id: string | null } | null)?.partner_id));
    });
    return () => { active = false; };
  }, [orderId, status, version]);

  useEffect(() => {
    const db = getSupabase();
    const ch = db.channel(realtimeTopic(`loja-chat-${orderId}`))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "order_messages", filter: `order_id=eq.${orderId}` }, () => setVersion((v) => v + 1))
      .subscribe();
    // conferência a cada 15 s para internet fraca
    const t = setInterval(() => setVersion((v) => v + 1), 15_000);
    return () => { clearInterval(t); void db.removeChannel(ch); };
  }, [orderId]);

  if (!msgs) return null;
  const channels = chatChannelsFor("loja", hasPartner);
  const open = isChatOpen(status);
  if (!open && msgs.length === 0) return null;
  const current = tab && channels.some((c) => c.channel === tab) ? tab : channels[0]?.channel ?? null;
  const list = msgs.filter((m) => m.channel === current);
  const count = (c: ChatChannel) => msgs.filter((m) => m.channel === c).length;

  const send = async (body: string) => {
    if (!current || !body.trim()) return;
    setBusy(true);
    setError(null);
    const { error: err } = await getSupabase().rpc("send_order_message", { order_id: orderId, channel: current, body: body.trim() });
    setBusy(false);
    if (err) return setError(err.message);
    setText("");
    setVersion((v) => v + 1);
  };

  return (
    <section className="chat-log store-chat" aria-label="Conversa do pedido">
      <div className="chat-head">
        <strong>{channels.length > 1 ? "Conversa do pedido" : `Conversa com o ${(channels[0]?.with ?? "cliente").toLowerCase()}`}</strong>
        <span className="muted small-up">Mensagens pelo app, sem telefone. A central da cidade pode ler.</span>
      </div>
      {channels.length > 1 ? (
        <div className="seg" role="tablist">
          {channels.map((c) => (
            <button key={c.channel} role="tab" aria-selected={current === c.channel} className={current === c.channel ? "on" : ""} onClick={() => setTab(c.channel)}>
              {c.with}{count(c.channel) ? ` · ${count(c.channel)}` : ""}
            </button>
          ))}
        </div>
      ) : null}
      {list.length === 0 ? (
        <p className="muted small-up chat-empty">
          {current === "loja_entregador"
            ? "Nenhuma mensagem com o entregador. Use para avisar quanto falta ou como entrar para buscar."
            : launched
              ? "Pedido lançado por telefone: se o cliente tiver o app, ele recebe aqui. Se não tiver, fale pelo telefone que ele passou."
              : "Nenhuma mensagem com o cliente. Use para avisar atraso, item em falta ou combinar uma troca. Ele recebe no app."}
        </p>
      ) : (
        <ul className="chat-lines">
          {list.map((m) => (
            <li key={m.id} className={`chat-line ${m.sender_role === "loja" ? "mine" : m.sender_role}`}>
              <span className="who">{WHO[m.sender_role]} · {time.format(new Date(m.created_at))}</span>
              <span className="body">{m.body}</span>
            </li>
          ))}
        </ul>
      )}
      {open && current ? (
        <>
          {storeQuickReplies(current, status, type).length ? (
            <div className="quick" role="group" aria-label="Respostas prontas">
              {storeQuickReplies(current, status, type).map((q) => <button key={q} type="button" className="chip" disabled={busy} onClick={() => void send(q)}>{q}</button>)}
            </div>
          ) : null}
          <form className="store-chat-send" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
            <input className="input" value={text} maxLength={500} placeholder="Escrever mensagem…" aria-label="Mensagem" onChange={(e) => setText(e.target.value)} />
            <button className="btn primary sm" disabled={busy || !text.trim()}>{busy ? "Enviando…" : "Enviar"}</button>
          </form>
        </>
      ) : <p className="muted small-up">O pedido terminou. A conversa fica só para leitura.</p>}
      {error ? <p className="error">{error}</p> : null}
    </section>
  );
}
