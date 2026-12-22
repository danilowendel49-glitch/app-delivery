"use client";

// Gerenciar lojas (lote 7): ordem no app, ações em massa, divulgar com QR Code e link,
// colunas escondidas no kanban da loja e copiar loja para esta cidade ou outra.
import { KANBAN_HIDEABLE, moveItem, storeShareLink, storeShareMessage } from "@app/shared";
import QRCode from "qrcode";
import { useEffect, useMemo, useState } from "react";
import { Drawer } from "@/components/loja/product-editor";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";

type Row = { id: string; name: string; status: string; is_open: boolean; app_position: number | null; kanban_hidden: string[] };
const STATUS: Record<string, string> = { ativa: "Ativa", pausada: "Pausada", bloqueada: "Bloqueada", em_analise: "Em análise" };
const clean = (n: string) => n.replace(/\s*\(teste\)/i, "");

/** Endereço do app do cliente na web. Na demonstração fica em /app do mesmo site. */
export function clientAppUrl() {
  const env = process.env.NEXT_PUBLIC_CLIENT_APP_URL;
  if (env) return env;
  return typeof window === "undefined" ? "" : `${window.location.origin}/app`;
}

function sortRows(list: Row[]) {
  return [...list].sort((a, b) => (a.app_position ?? 1e9) - (b.app_position ?? 1e9) || a.name.localeCompare(b.name, "pt-BR"));
}

export function StoresAdminPage() {
  const { city, cities, isAdmin } = useCity();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [order, setOrder] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ id: string; kind: "divulgar" | "kanban" | "copiar" } | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().from("stores").select("id, name, status, is_open, app_position, kanban_hidden").eq("city_id", city.id)
      .then(({ data }) => {
        if (!active) return;
        const list = sortRows((data ?? []) as Row[]);
        setRows(list);
        setOrder(list.map((r) => r.id));
      });
    return () => { active = false; };
  }, [city.id, version]);

  const byId = useMemo(() => new Map((rows ?? []).map((r) => [r.id, r])), [rows]);
  if (!rows) return <p className="muted">Carregando…</p>;
  const changedOrder = order.join() !== sortRows(rows).map((r) => r.id).join() || rows.some((r) => r.app_position === null);
  const db = getSupabase();
  const done = (error: { message: string } | null, text: string) => {
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text });
    setVersion((v) => v + 1);
  };

  const saveOrder = async () => {
    setBusy(true);
    const { error } = await db.rpc("city_set_store_order", { city: city.id, store_ids: order });
    setBusy(false);
    done(error, "Ordem salva. O app do cliente já mostra as lojas nessa ordem (abertas primeiro).");
  };
  const bulk = async (action: "abrir" | "fechar" | "ativar" | "pausar") => {
    setBusy(true);
    const { data, error } = await db.rpc("city_bulk_stores", { city: city.id, store_ids: [...selected], action });
    setBusy(false);
    const verb = { abrir: "abertas", fechar: "fechadas", ativar: "ativadas", pausar: "pausadas" }[action];
    done(error, `${data ?? 0} ${data === 1 ? "loja" : "lojas"} ${data === 1 ? verb.replace(/s$/, "") : verb}.`);
    setSelected(new Set());
  };
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const all = selected.size === rows.length;

  return (
    <>
      <div className="row">
        <div><p className="muted">{city.name} · ordem no app, ações em massa e divulgação</p><h1 className="h1">Gerenciar lojas</h1></div>
        <button className="btn primary" disabled={busy || !changedOrder} onClick={saveOrder}>Salvar ordem</button>
      </div>
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}

      <section className="card">
        <div className="row">
          <label className="check"><input type="checkbox" checked={all} onChange={() => setSelected(all ? new Set() : new Set(rows.map((r) => r.id)))} /> {selected.size ? `${selected.size} selecionada${selected.size > 1 ? "s" : ""}` : "Selecionar todas"}</label>
          <div className="row-left">
            <button className="btn sm" disabled={busy || !selected.size} onClick={() => bulk("abrir")}>Abrir</button>
            <button className="btn sm" disabled={busy || !selected.size} onClick={() => bulk("fechar")}>Fechar</button>
            {isAdmin ? <button className="btn sm" disabled={busy || !selected.size} onClick={() => bulk("ativar")}>Ativar</button> : null}
            {isAdmin ? <button className="btn sm danger" disabled={busy || !selected.size} onClick={() => bulk("pausar")}>Pausar</button> : null}
          </div>
        </div>
        <p className="muted small-up">Abrir e fechar mudam o botão &quot;aberta&quot; da loja; o horário de cada uma continua valendo. Ativar e pausar mudam a situação (só o franqueado). Use as setas para escolher a ordem em que as lojas aparecem no app e clique em Salvar ordem.</p>
        <div style={{ overflowX: "auto" }}>
          <table className="table" aria-label="Lojas da cidade">
            <thead><tr><th /><th>Ordem</th><th>Loja</th><th>Situação</th><th /></tr></thead>
            <tbody>
              {order.map((id, i) => {
                const r = byId.get(id);
                if (!r) return null;
                return (
                  <tr key={id}>
                    <td><input type="checkbox" checked={selected.has(id)} onChange={() => toggle(id)} aria-label={`Selecionar ${clean(r.name)}`} /></td>
                    <td className="num">
                      <span className="row-left" style={{ gap: 4 }}>
                        <strong>{i + 1}º</strong>
                        <button className="btn sm" aria-label={`Subir ${clean(r.name)}`} disabled={i === 0} onClick={() => setOrder((o) => moveItem(o, i, -1))}>↑</button>
                        <button className="btn sm" aria-label={`Descer ${clean(r.name)}`} disabled={i === order.length - 1} onClick={() => setOrder((o) => moveItem(o, i, 1))}>↓</button>
                      </span>
                    </td>
                    <td><strong>{clean(r.name)}</strong>{r.kanban_hidden.length ? <div className="muted small-up">kanban sem: {r.kanban_hidden.map((k) => KANBAN_HIDEABLE.find((x) => x.key === k)?.label ?? k).join(", ")}</div> : null}</td>
                    <td className={r.status !== "ativa" ? "error-text" : r.is_open ? "ok-text" : "muted"}>{r.status !== "ativa" ? STATUS[r.status] ?? r.status : r.is_open ? "Aberta" : "Fechada"}</td>
                    <td className="num">
                      <span className="row-left" style={{ gap: 4, justifyContent: "flex-end" }}>
                        <button className="btn sm" onClick={() => setOpen({ id, kind: "divulgar" })}>Divulgar</button>
                        <button className="btn sm" onClick={() => setOpen({ id, kind: "kanban" })}>Kanban</button>
                        {isAdmin ? <button className="btn sm" onClick={() => setOpen({ id, kind: "copiar" })}>Copiar</button> : null}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {open && byId.get(open.id) ? (
        <Drawer onClose={() => setOpen(null)}>
            {open.kind === "divulgar" ? <ShareStore store={byId.get(open.id)!} onClose={() => setOpen(null)} /> : null}
            {open.kind === "kanban" ? <KanbanSettings store={byId.get(open.id)!} onClose={() => setOpen(null)} onDone={(e) => { setOpen(null); done(e, "Kanban da loja atualizado."); }} /> : null}
            {open.kind === "copiar" ? <CopyStore store={byId.get(open.id)!} cities={cities} currentCity={city.id} onClose={() => setOpen(null)} onDone={(e, t) => { setOpen(null); done(e, t); }} /> : null}
        </Drawer>
      ) : null}
    </>
  );
}

function ShareStore({ store, onClose }: { store: Row; onClose: () => void }) {
  const link = storeShareLink(clientAppUrl(), store.id);
  const [svg, setSvg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let active = true;
    void QRCode.toString(link, { type: "svg", margin: 1, width: 240, color: { dark: "#1B1B1F", light: "#FFFFFF" } }).then((s) => { if (active) setSvg(s); });
    return () => { active = false; };
  }, [link]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setCopied(false); }
  };
  const print = () => {
    const w = window.open("", "_blank", "width=420,height=600");
    if (!w || !svg) return;
    w.document.write(`<!doctype html><html lang="pt-BR"><head><title>${clean(store.name)}</title><style>body{font-family:'Plus Jakarta Sans',sans-serif;text-align:center;padding:24px;color:#1B1B1F}h1{font-size:22px;margin:0 0 4px}p{margin:8px 0;color:#555}svg{width:260px;height:260px}</style></head><body><h1>${clean(store.name)}</h1><p>Aponte a câmera e peça pelo app</p>${svg}<p style="font-size:12px;word-break:break-all">${link}</p></body></html>`);
    w.document.close();
    w.focus();
    w.print();
  };
  return (
    <>
      <div className="row"><h2 className="h1">Divulgar {clean(store.name)}</h2><button className="btn sm" onClick={onClose}>Fechar</button></div>
      <p className="muted small-up">O cliente aponta a câmera do celular para o QR Code e cai direto no cardápio da loja.</p>
      <div style={{ display: "grid", placeItems: "center" }} aria-label="QR Code da loja">
        {svg ? <div style={{ width: 240, height: 240 }} dangerouslySetInnerHTML={{ __html: svg }} /> : <p className="muted">Gerando…</p>}
      </div>
      <input className="input" readOnly value={link} aria-label="Link da loja" onFocus={(e) => e.currentTarget.select()} />
      <div className="row-left">
        <button className="btn sm primary" onClick={() => void copy()}>{copied ? "Link copiado" : "Copiar link"}</button>
        <a className="btn sm" href={`https://wa.me/?text=${encodeURIComponent(storeShareMessage(clean(store.name), link))}`} target="_blank" rel="noreferrer">Enviar por WhatsApp</a>
        <button className="btn sm" disabled={!svg} onClick={print}>Imprimir</button>
      </div>
    </>
  );
}

function KanbanSettings({ store, onClose, onDone }: { store: Row; onClose: () => void; onDone: (e: { message: string } | null) => void }) {
  const [hidden, setHidden] = useState<string[]>(store.kanban_hidden);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const { error } = await getSupabase().from("stores").update({ kanban_hidden: hidden }).eq("id", store.id);
    setBusy(false);
    onDone(error);
  };
  return (
    <>
      <div className="row"><h2 className="h1">Kanban da {clean(store.name)}</h2><button className="btn sm" onClick={onClose}>Fechar</button></div>
      <p className="muted small-up">Marque as colunas que a loja não precisa ver no kanban. Novos e Em preparo sempre aparecem. A lista de pedidos continua mostrando tudo.</p>
      {KANBAN_HIDEABLE.map((c) => (
        <label key={c.key} className="check">
          <input type="checkbox" checked={hidden.includes(c.key)} onChange={(e) => setHidden((h) => (e.target.checked ? [...h, c.key] : h.filter((x) => x !== c.key)))} />
          Esconder &quot;{c.label}&quot;
        </label>
      ))}
      <button className="btn primary" disabled={busy} onClick={save}>{busy ? "Salvando…" : "Salvar"}</button>
    </>
  );
}

function CopyStore({ store, cities, currentCity, onClose, onDone }: {
  store: Row; cities: { id: string; name: string }[]; currentCity: string; onClose: () => void; onDone: (e: { message: string } | null, text: string) => void;
}) {
  const [target, setTarget] = useState(currentCity);
  const [name, setName] = useState(clean(store.name));
  const [busy, setBusy] = useState(false);
  const copy = async () => {
    setBusy(true);
    const { error } = await getSupabase().rpc("city_copy_store", { store: store.id, target_city: target, new_name: name });
    setBusy(false);
    const where = cities.find((c) => c.id === target)?.name ?? "";
    onDone(error, `Cópia de ${clean(store.name)} criada em ${where}, em análise e fechada. Falta ligar o dono, a chave Pix e o documento antes de aprovar.`);
  };
  return (
    <>
      <div className="row"><h2 className="h1">Copiar {clean(store.name)}</h2><button className="btn sm" onClick={onClose}>Fechar</button></div>
      <p className="muted small-up">Copia os dados, os horários e o cardápio inteiro (categorias, produtos, opções e combos). Não copia dono, equipe, chave Pix, documento, avaliações, pedidos nem dinheiro. A cópia nasce em análise e fechada.</p>
      <label className="field">Para qual cidade
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          {cities.map((c) => <option key={c.id} value={c.id}>{c.name}{c.id === currentCity ? " (esta)" : ""}</option>)}
        </select>
      </label>
      <label className="field">Nome da loja nova<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      {cities.length < 2 ? <p className="muted small-up">Você só administra esta cidade. Para copiar para outra, peça à rede.</p> : null}
      <button className="btn primary" disabled={busy || !name.trim()} onClick={copy}>{busy ? "Copiando…" : "Copiar loja"}</button>
    </>
  );
}
