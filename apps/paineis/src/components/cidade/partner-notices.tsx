"use client";

// Avisos da central para os entregadores. O entregador vê uma janela ao abrir o app (e recebe no celular,
// se tiver o app instalado) e toca em "Entendi". É só informação: não bloqueia ninguém de trabalhar.
import { Loading } from "@/components/ui";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";
import { Ico } from "@/components/viz";

type Notice = {
  id: string; title: string; body: string; created_at: string; archived_at: string | null;
  read: { partner_id: string; name: string; read_at: string }[];
  missing: { partner_id: string; name: string }[];
};
const clean = (n: string) => n.replace(/\s*\(teste\)/i, "");
const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

export function PartnerNotices() {
  const { city } = useCity();
  const [list, setList] = useState<Notice[] | null>(null);
  const [version, setVersion] = useState(0);
  const [form, setForm] = useState({ title: "", body: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_partner_notices", { city: city.id }).then(({ data, error }) => {
      if (!active) return;
      if (error) setMsg({ ok: false, text: error.message });
      setList((data ?? []) as unknown as Notice[]);
    });
    return () => { active = false; };
  }, [city.id, version]);

  const send = async () => {
    setBusy(true);
    const { error } = await getSupabase().rpc("city_save_partner_notice", { city: city.id, title: form.title, body: form.body });
    setBusy(false);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Aviso enviado. Os entregadores veem ao abrir o app." });
    if (!error) setForm({ title: "", body: "" });
    setVersion((v) => v + 1);
  };
  const archive = async (id: string) => {
    const { error } = await getSupabase().rpc("city_archive_partner_notice", { notice_id: id });
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Aviso arquivado. Quem ainda não leu não vai mais ver." });
    setVersion((v) => v + 1);
  };

  return (
    <>
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
      <section className="card stack">
        <h2>Novo aviso para os entregadores</h2>
        <label className="field">Título<input maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Rua 7 interditada hoje" /></label>
        <label className="field">Texto
          <textarea rows={5} maxLength={4000} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="Explique em poucas linhas." />
        </label>
        <p className="muted small-up">Vai para todos os entregadores aprovados da cidade. Fica registrado quem leu e quando. O aviso só informa: ninguém fica impedido de receber pedidos por não ter lido.</p>
        <button className="btn primary" disabled={busy || !form.title.trim() || !form.body.trim()} onClick={send}>{busy ? "Enviando…" : "Enviar aviso"}</button>
      </section>

      <section className="card">
        <h2>Avisos enviados aos entregadores</h2>
        {!list ? <Loading kind="table" /> : list.length === 0 ? <p className="muted empty-note">Nenhum aviso ainda.</p> : null}
        <ul className="people">
          {(list ?? []).map((n) => (
            <li className="d-block" key={n.id}>
              <div className="row">
                <div className="grow">
                  <strong>{n.title}</strong>
                  <div className="muted small-up">{when(n.created_at)}{n.archived_at ? " · arquivado" : ""}</div>
                </div>
                <div className="right">
                  <strong>{n.read.length} de {n.read.length + n.missing.length}</strong>
                  <div className="muted small-up">entregadores leram</div>
                </div>
              </div>
              <div className="row-left mt-4">
                <button className="btn sm" onClick={() => setOpenId(openId === n.id ? null : n.id)}>{openId === n.id ? "Esconder" : "Ver quem leu"}</button>
                {!n.archived_at ? <button className="btn sm" onClick={() => void archive(n.id)}>Arquivar</button> : null}
              </div>
              {openId === n.id ? (
                <div className="stack mt-8">
                  <p className="prewrap">{n.body}</p>
                  <div><strong className="small-up">Leram</strong>
                    {n.read.length === 0 ? <p className="muted small-up">Ninguém ainda.</p> : n.read.map((r) => <div key={r.partner_id} className="small-up"><Ico name="pronto" size={12} className="ico-inline t-ok" /> {clean(r.name)} · {when(r.read_at)}</div>)}
                  </div>
                  <div><strong className="small-up">Faltam</strong>
                    {n.missing.length === 0 ? <p className="muted small-up">Todos leram.</p> : n.missing.map((r) => <div key={r.partner_id} className="small-up warn-text">{clean(r.name)}</div>)}
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
