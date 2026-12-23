"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "@/components/cidade/city-context";
import { useStore } from "@/components/loja/store-context";

type Ticket = {
  id: string; category: string; subject: string; body: string; status: string; reply: string | null;
  created_at: string; replied_at: string | null; stores: { name: string } | null; assistant_chat_id: string | null;
};
// Respostas prontas da central: um toque preenche o campo, e dá para ajustar antes de enviar
const QUICK_REPLIES: [string, string][] = [
  ["Estamos vendo", "Recebemos seu chamado e já estamos vendo. Voltamos a falar aqui em poucos minutos."],
  ["Resolvido", "Resolvemos o que você avisou. Se acontecer de novo, é só chamar por aqui."],
  ["Entregador a caminho", "Já passamos o pedido para um entregador. Ele está a caminho."],
  ["Devolução pedida", "Pedimos a devolução do valor. Ela volta pela mesma forma de pagamento, no prazo do banco."],
  ["Falamos com a loja", "Já falamos com a loja e ela está cuidando do seu pedido."],
  ["Preciso de mais dados", "Para ajudar, precisamos de mais detalhes. Pode contar o que aconteceu e, se for de um pedido, o número dele?"],
];
const SELECT = "id, category, subject, body, status, reply, created_at, replied_at, assistant_chat_id, stores(name)";
export const SUPPORT_CATEGORY: Record<string, string> = { duvida: "Dúvida", sugestao: "Sugestão", problema: "Problema" };
const STATUS: Record<string, { label: string; cls: string }> = {
  aberto: { label: "Aguardando resposta", cls: "sla warn" },
  respondido: { label: "Respondido", cls: "sla ok" },
  fechado: { label: "Encerrado", cls: "sla" },
};
const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Chamado aberto pela assistente virtual: a central lê a conversa inteira antes de responder. */
function AssistantTranscript({ chatId }: { chatId: string }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<{ id: number; role: string; body: string; created_at: string }[] | null>(null);
  useEffect(() => {
    if (!open) return;
    let active = true;
    getSupabase().from("assistant_messages").select("id, role, body, created_at").eq("chat_id", chatId).order("id").limit(200)
      .then(({ data }) => {
        if (active) setRows(data ?? []);
      });
    return () => {
      active = false;
    };
  }, [open, chatId]);
  return (
    <div className="stack">
      <div><button className="linkbtn" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Fechar a conversa com a assistente" : "Ver a conversa com a assistente virtual"}</button></div>
      {open ? (!rows ? <p className="muted">Carregando…</p> : (
        <div className="stack" aria-label="Conversa do cliente com a assistente virtual">
          {rows.map((m) => (
            <div key={m.id} className="tip">
              <strong>{m.role === "user" ? "Cliente" : "Assistente virtual"} · {when(m.created_at)}</strong>
              <span style={{ whiteSpace: "pre-wrap" }}>{m.body}</span>
            </div>
          ))}
        </div>
      )) : null}
    </div>
  );
}

function TicketCard({ t, showStore, children }: { t: Ticket; showStore?: boolean; children?: React.ReactNode }) {
  return (
    <div className="review">
      <div className="row-left">
        <strong>{t.subject}</strong>
        <span className="muted">{t.category === "sos" ? "SOS" : SUPPORT_CATEGORY[t.category] ?? t.category}{showStore && t.stores ? ` · ${t.stores.name}` : ""} · {when(t.created_at)}</span>
        <span className={STATUS[t.status]?.cls ?? "sla"}>{STATUS[t.status]?.label ?? t.status}</span>
      </div>
      {t.body ? <div style={{ whiteSpace: "pre-wrap" }}>{t.body}</div> : null}
      {showStore && t.assistant_chat_id ? <AssistantTranscript chatId={t.assistant_chat_id} /> : null}
      {t.reply ? <div className="tip"><strong>Resposta da central{t.replied_at ? ` · ${when(t.replied_at)}` : ""}</strong><span style={{ whiteSpace: "pre-wrap" }}>{t.reply}</span></div> : null}
      {children}
    </div>
  );
}

/** Painel da loja: abrir e acompanhar chamados. */
export function StoreSupportPage() {
  const { store } = useStore();
  const [rows, setRows] = useState<Ticket[] | null>(null);
  const [category, setCategory] = useState("duvida");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    getSupabase().from("support_tickets").select(SELECT).eq("store_id", store.id).order("created_at", { ascending: false }).limit(100)
      .then(({ data, error: err }) => { if (active) { if (err) setError(err.message); setRows((data ?? []) as unknown as Ticket[]); } });
    return () => { active = false; };
  }, [store.id, version]);

  const send = async () => {
    setOk(null);
    if (subject.trim().length < 3) return setError("Escreva o assunto em poucas palavras.");
    setSending(true);
    const { data: auth } = await getSupabase().auth.getUser();
    const { error: err } = await getSupabase().from("support_tickets").insert({
      city_id: store.city_id, store_id: store.id, author_id: auth.user!.id, category, subject: subject.trim(), body: body.trim(),
    });
    setSending(false);
    if (err) return setError(err.message);
    setError(null); setSubject(""); setBody(""); setOk("Chamado enviado. A central responde por aqui.");
    setVersion((v) => v + 1);
  };

  return (
    <>
      <div className="row"><div><p className="muted">Fale com a central da cidade</p><h1 className="h1">Suporte</h1></div></div>
      <section className="card stack">
        <strong>Abrir chamado</strong>
        <div className="row-left">
          <select className="input" aria-label="Tipo do chamado" value={category} onChange={(e) => setCategory(e.target.value)}>
            {Object.entries(SUPPORT_CATEGORY).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
          <input className="input" style={{ flex: 1 }} aria-label="Assunto" placeholder="Assunto" maxLength={120} value={subject} onChange={(e) => setSubject(e.target.value)} />
        </div>
        <textarea className="input" aria-label="Mensagem" placeholder="Conte o que aconteceu ou o que você precisa" rows={4} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
        <div className="row-left"><button className="btn primary" disabled={sending} onClick={() => void send()}>{sending ? "Enviando…" : "Enviar chamado"}</button>
          {ok ? <span className="ok-msg">{ok}</span> : null}</div>
        {error ? <p className="error">{error}</p> : null}
      </section>
      {!rows ? <p className="muted">Carregando…</p> : (
        <section className="card" style={{ marginTop: 16 }}>
          {rows.length === 0 ? <p>Nenhum chamado aberto por esta loja.</p> : null}
          {rows.map((t) => <TicketCard key={t.id} t={t} />)}
        </section>
      )}
    </>
  );
}

/** Painel da cidade: responder e encerrar os chamados das lojas, dos clientes e dos entregadores. */
export function CitySupportPage() {
  const { city } = useCity();
  const [rows, setRows] = useState<Ticket[] | null>(null);
  const [filter, setFilter] = useState<"aberto" | "respondido" | "fechado" | "todos">("aberto");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  // Copiloto: resumo e rascunho de resposta feitos pela inteligência artificial (a central confere e envia)
  const [copilotOn, setCopilotOn] = useState(false);
  const [ai, setAi] = useState<Record<string, { busy?: boolean; summary?: string; error?: string; simulated?: boolean }>>({});

  useEffect(() => {
    let active = true;
    getSupabase().from("cities").select("rules").eq("id", city.id).maybeSingle().then(({ data }) => {
      if (active) setCopilotOn(Number((data?.rules as Record<string, unknown> | null)?.ai_copilot_enabled ?? 0) === 1);
    });
    return () => { active = false; };
  }, [city.id]);

  const suggest = async (t: Ticket) => {
    setAi((a) => ({ ...a, [t.id]: { busy: true } }));
    const { data, error: err } = await getSupabase().functions.invoke("copiloto", { body: { ticket_id: t.id } });
    if (err) {
      const body = await (err as { context?: Response }).context?.json?.().catch(() => null);
      return setAi((a) => ({ ...a, [t.id]: { error: body?.error ?? "Não deu para preparar o rascunho agora." } }));
    }
    const r = data as { summary: string; reply: string; simulated: boolean };
    setAi((a) => ({ ...a, [t.id]: { summary: r.summary, simulated: r.simulated } }));
    setDraft((d) => ({ ...d, [t.id]: r.reply }));
  };

  useEffect(() => {
    let active = true;
    getSupabase().from("support_tickets").select(SELECT).eq("city_id", city.id).order("created_at", { ascending: false }).limit(200)
      .then(({ data, error: err }) => { if (active) { if (err) setError(err.message); setRows((data ?? []) as unknown as Ticket[]); } });
    return () => { active = false; };
  }, [city.id, version]);

  const update = async (t: Ticket, patch: { reply?: string; status?: string }) => {
    const { error: err } = await getSupabase().from("support_tickets").update(patch).eq("id", t.id);
    if (err) return setError(err.message);
    setError(null); setDraft((d) => ({ ...d, [t.id]: "" })); setVersion((v) => v + 1);
  };

  const shown = (rows ?? []).filter((t) => filter === "todos" || t.status === filter);
  const count = (s: string) => (rows ?? []).filter((t) => t.status === s).length;
  return (
    <>
      <div className="row">
        <div><p className="muted">{city.name} · chamados das lojas, dos clientes e dos entregadores</p><h1 className="h1">Suporte</h1></div>
        <div className="seg">
          {([["aberto", `Aguardando (${count("aberto")})`], ["respondido", "Respondidos"], ["fechado", "Encerrados"], ["todos", "Todos"]] as const).map(([k, label]) => (
            <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{label}</button>
          ))}
        </div>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {!rows ? <p className="muted">Carregando…</p> : (
        <section className="card">
          {shown.length === 0 ? <p>{filter === "aberto" ? "Nenhum chamado esperando resposta." : "Nenhum chamado aqui."}</p> : null}
          {shown.map((t) => (
            <TicketCard key={t.id} t={t} showStore>
              {ai[t.id]?.summary ? (
                <div className="tip" aria-live="polite">
                  <strong>Resumo da inteligência artificial{ai[t.id]?.simulated ? " (demonstração)" : ""}</strong>
                  <span>{ai[t.id]?.summary}</span>
                  <span className="muted small-up" style={{ display: "block", marginTop: 4 }}>O rascunho da resposta está no campo abaixo. Confira e ajuste antes de enviar.</span>
                </div>
              ) : null}
              {ai[t.id]?.error ? <p className="error-text">{ai[t.id]?.error}</p> : null}
              {t.status !== "fechado" ? (
                <div className="row-left" style={{ flexWrap: "wrap" }} aria-label="Respostas prontas">
                  {copilotOn ? (
                    <button className="btn sm" disabled={ai[t.id]?.busy} onClick={() => void suggest(t)}>
                      {ai[t.id]?.busy ? "Preparando…" : "✨ Sugerir resposta com IA"}
                    </button>
                  ) : null}
                  {QUICK_REPLIES.map(([label, text]) => (
                    <button key={label} className="tag" style={{ cursor: "pointer", border: 0 }} title={text}
                      onClick={() => setDraft((d) => ({ ...d, [t.id]: text }))}>{label}</button>
                  ))}
                </div>
              ) : null}
              {t.status !== "fechado" ? (
                <div className="row-left">
                  <input className="input" style={{ flex: 1 }} aria-label={`Resposta para ${t.subject}`} placeholder={t.reply ? "Escrever outra resposta" : "Responder"} maxLength={2000}
                    value={draft[t.id] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [t.id]: e.target.value }))} />
                  <button className="btn primary" disabled={!(draft[t.id] ?? "").trim()} onClick={() => void update(t, { reply: draft[t.id]!.trim() })}>Responder</button>
                  <button className="btn" onClick={() => void update(t, { status: "fechado" })}>Encerrar</button>
                </div>
              ) : <div><button className="linkbtn" onClick={() => void update(t, { status: t.reply ? "respondido" : "aberto" })}>Reabrir</button></div>}
            </TicketCard>
          ))}
        </section>
      )}
    </>
  );
}
