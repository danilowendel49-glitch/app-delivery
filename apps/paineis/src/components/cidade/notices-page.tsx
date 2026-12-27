"use client";

// Avisos da central para as lojas (lote 7). A loja vê uma janela no painel e no app e só segue
// depois de clicar em "Li e concordo" (ou "Entendi", quando o aviso não precisa de aceite).
import { Loading } from "@/components/ui";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";
import { PartnerNotices } from "./partner-notices";
import { Ico } from "@/components/viz";

type Notice = {
  id: string; title: string; body: string; must_accept: boolean; created_at: string; archived_at: string | null;
  read: { store_id: string; name: string; read_at: string; by: string }[];
  missing: { store_id: string; name: string }[];
};
const clean = (n: string) => n.replace(/\s*\(teste\)/i, "");
const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

export function NoticesPage() {
  const { city } = useCity();
  const [list, setList] = useState<Notice[] | null>(null);
  const [version, setVersion] = useState(0);
  const [form, setForm] = useState({ title: "", body: "", must_accept: true });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [audience, setAudience] = useState<"lojas" | "entregadores">("lojas");

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_notices", { city: city.id }).then(({ data, error }) => {
      if (!active) return;
      if (error) setMsg({ ok: false, text: error.message });
      setList((data ?? []) as unknown as Notice[]);
    });
    return () => { active = false; };
  }, [city.id, version]);

  const send = async () => {
    setBusy(true);
    const { error } = await getSupabase().rpc("city_save_notice", { city: city.id, title: form.title, body: form.body, must_accept: form.must_accept });
    setBusy(false);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Aviso enviado. As lojas veem na próxima vez que abrirem o painel ou o app." });
    if (!error) setForm({ title: "", body: "", must_accept: true });
    setVersion((v) => v + 1);
  };
  const archive = async (id: string) => {
    const { error } = await getSupabase().rpc("city_archive_notice", { notice_id: id });
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Aviso arquivado. Quem ainda não leu não vai mais ver." });
    setVersion((v) => v + 1);
  };

  return (
    <>
      <div className="row">
        <div><p className="muted">{city.name} · mensagens da central para as lojas e para os entregadores</p><h1 className="h1">Avisos</h1></div>
        <div className="seg">
          <button className={audience === "lojas" ? "on" : ""} onClick={() => setAudience("lojas")}>Lojas</button>
          <button className={audience === "entregadores" ? "on" : ""} onClick={() => setAudience("entregadores")}>Entregadores</button>
        </div>
      </div>
      {audience === "entregadores" ? <PartnerNotices /> : (
      <>
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
      <section className="card stack">
        <h2>Novo aviso</h2>
        <label className="field">Título<input maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Novo horário de coleta" /></label>
        <label className="field">Texto
          <textarea rows={5} maxLength={4000} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="Explique a mudança em poucas linhas." />
        </label>
        <label className="check"><input type="checkbox" checked={form.must_accept} onChange={(e) => setForm({ ...form, must_accept: e.target.checked })} /> A loja precisa clicar em &quot;Li e concordo&quot;</label>
        <p className="muted small-up">Vai para todas as lojas da cidade. Fica registrado quem leu e quando.</p>
        <button className="btn primary" disabled={busy || !form.title.trim() || !form.body.trim()} onClick={send}>{busy ? "Enviando…" : "Enviar aviso"}</button>
      </section>

      <section className="card">
        <h2>Avisos enviados</h2>
        {!list ? <Loading kind="table" /> : list.length === 0 ? <p className="muted empty-note">Nenhum aviso ainda.</p> : null}
        <ul className="people">
          {(list ?? []).map((n) => (
            <li className="d-block" key={n.id}>
              <div className="row">
                <div className="grow">
                  <strong>{n.title}</strong>
                  <div className="muted small-up">{when(n.created_at)} · {n.must_accept ? "pede Li e concordo" : "só leitura"}{n.archived_at ? " · arquivado" : ""}</div>
                </div>
                <div className="right">
                  <strong>{n.read.length} de {n.read.length + n.missing.length}</strong>
                  <div className="muted small-up">lojas leram</div>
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
                    {n.read.length === 0 ? <p className="muted small-up">Ninguém ainda.</p> : n.read.map((r) => <div key={r.store_id} className="small-up"><Ico name="pronto" size={12} className="ico-inline t-ok" /> {clean(r.name)} · {r.by} · {when(r.read_at)}</div>)}
                  </div>
                  <div><strong className="small-up">Faltam</strong>
                    {n.missing.length === 0 ? <p className="muted small-up">Todas leram.</p> : n.missing.map((r) => <div key={r.store_id} className="small-up warn-text">{clean(r.name)}</div>)}
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
      </>
      )}
    </>
  );
}
