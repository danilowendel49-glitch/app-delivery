"use client";

// Gerenciar lojas (lote 7): ordem no app (modo misturado com destaques, mais perto ou manual), ações em massa,
// divulgar com QR Code e link,
// colunas escondidas no kanban da loja e copiar loja para esta cidade ou outra.
import { RowMenu, StatusTag, Loading } from "@/components/ui";
import { isStoreOpenNow, KANBAN_HIDEABLE, MAX_FEATURED_STORES, moveItem, STORE_ORDER_MODES, storeOrderMode, storeShareLink, storeShareMessage, type StoreHour, type StoreOrderMode } from "@app/shared";
import QRCode from "qrcode";
import { useEffect, useMemo, useState } from "react";
import { Drawer } from "@/components/loja/product-editor";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";
import { Ico } from "@/components/viz";

type Row = { id: string; name: string; logo_url: string | null; cover_url: string | null; status: string; is_open: boolean; app_position: number | null; app_featured: boolean; kanban_hidden: string[]; store_hours?: StoreHour[] };
const STATUS: Record<string, string> = { ativa: "Ativa", pausada: "Pausada", bloqueada: "Bloqueada", em_analise: "Em análise" };
const clean = (n: string) => n.replace(/\s*\(teste\)/i, "");

/** Endereço do app do cliente na web. Na demonstração fica em /app do mesmo site. */
export function clientAppUrl() {
  const env = process.env.NEXT_PUBLIC_CLIENT_APP_URL;
  if (env) return env;
  return typeof window === "undefined" ? "" : `${window.location.origin}/app`;
}

function sortRows(list: Row[]) {
  return [...list].sort((a, b) => Number(b.app_featured) - Number(a.app_featured) || (a.app_position ?? 1e9) - (b.app_position ?? 1e9) || a.name.localeCompare(b.name, "pt-BR"));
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
  const [rules, setRules] = useState<Record<string, unknown> | null>(null);
  const [featured, setFeatured] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    getSupabase().from("stores").select("id, name, logo_url, cover_url, status, is_open, app_position, app_featured, kanban_hidden, store_hours(weekday, opens_at, closes_at)").eq("city_id", city.id)
      .then(({ data }) => {
        if (!active) return;
        const list = sortRows((data ?? []) as Row[]);
        setRows(list);
        setOrder(list.map((r) => r.id));
        setFeatured(list.filter((r) => r.app_featured).map((r) => r.id));
      });
    getSupabase().from("cities").select("rules").eq("id", city.id).single()
      .then(({ data }) => { if (active) setRules(((data?.rules ?? {}) as Record<string, unknown>) ?? {}); });
    return () => { active = false; };
  }, [city.id, version]);

  const byId = useMemo(() => new Map((rows ?? []).map((r) => [r.id, r])), [rows]);
  if (!rows || !rules) return <Loading kind="page" />;
  const mode = storeOrderMode(rules.store_order_mode);
  const savedFeatured = sortRows(rows).filter((r) => r.app_featured).map((r) => r.id);
  // No modo misturado, os destaques sobem para o alto da lista, na ordem das setas
  const shownOrder = mode === "misturada" ? [...order.filter((id) => featured.includes(id)), ...order.filter((id) => !featured.includes(id))] : order;
  const changedOrder = mode === "manual"
    ? order.join() !== sortRows(rows).map((r) => r.id).join() || rows.some((r) => r.app_position === null)
    : mode === "misturada" && shownOrder.filter((id) => featured.includes(id)).join() !== savedFeatured.join();
  const db = getSupabase();
  const done = (error: { message: string } | null, text: string) => {
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text });
    setVersion((v) => v + 1);
  };

  const saveOrder = async () => {
    setBusy(true);
    if (mode === "misturada") {
      const { error } = await db.rpc("city_set_featured_stores", { city: city.id, store_ids: shownOrder.filter((id) => featured.includes(id)) });
      setBusy(false);
      return done(error, "Destaques salvos. No app, eles aparecem no alto (quando abertos); as outras lojas seguem a ordem automática.");
    }
    const { error } = await db.rpc("city_set_store_order", { city: city.id, store_ids: order });
    setBusy(false);
    done(error, "Ordem salva. O app do cliente já mostra as lojas nessa ordem (abertas primeiro).");
  };
  const saveMode = async (m: StoreOrderMode) => {
    setBusy(true);
    const next = { ...rules, store_order_mode: m };
    const { error } = await db.from("cities").update({ rules: next as never }).eq("id", city.id);
    setBusy(false);
    if (!error) setRules(next);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: `Ordem do app: ${STORE_ORDER_MODES.find((x) => x.key === m)?.label}.` });
  };
  const toggleFeatured = (id: string) => setFeatured((f) => (f.includes(id) ? f.filter((x) => x !== id) : f.length >= MAX_FEATURED_STORES ? f : [...f, id]));
  const moveShown = (i: number, delta: -1 | 1) => {
    const next = moveItem(shownOrder, i, delta);
    setOrder(next);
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
        <div><h1 className="h1">Lojas no app</h1><p className="muted">{city.name} · ordem no app, ações em massa e divulgação</p></div>
        {mode !== "perto" ? <button className="btn primary" disabled={busy || !changedOrder} onClick={saveOrder}>{mode === "misturada" ? "Salvar destaques" : "Salvar ordem"}</button> : null}
      </div>
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}

      <section className="card">
        <h2 className="m-0">Ordem das lojas no app</h2>
        <p className="section-note">Loja aberta sempre vem antes de fechada, e o cliente ainda pode reordenar. {isAdmin ? "" : "Só o franqueado troca o modo."}</p>
        <div className="order-modes" role="radiogroup" aria-label="Modo de ordem das lojas" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10, marginTop: 10 }}>
          {STORE_ORDER_MODES.map((m) => (
            <label key={m.key} className="card" style={{ cursor: isAdmin ? "pointer" : "default", margin: 0, borderColor: mode === m.key ? "var(--accent)" : undefined, borderWidth: mode === m.key ? 2 : undefined }}>
              <span className="row-left gap-8">
                <input type="radio" style={{ accentColor: "var(--accent)" }} name="store-order-mode" checked={mode === m.key} disabled={busy || !isAdmin} onChange={() => void saveMode(m.key)} />
                <strong>{m.label}</strong>{m.key === "misturada" ? <span className="muted small-up">(recomendado)</span> : null}
              </span>
              <div className="muted small-up mt-4">{m.hint}</div>
            </label>
          ))}
        </div>
      </section>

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
        <p className="section-note">{mode === "manual" ? "Use as setas para escolher a ordem e clique em Salvar ordem."
          : mode === "misturada" ? `Destaques ficam no alto do app: ${featured.length} de ${MAX_FEATURED_STORES} marcados. As outras seguem a ordem automática.`
          : "As lojas aparecem pela distância até o cliente."} Abrir e fechar mudam o botão da loja; o horário continua valendo.</p>
        <div className="ox-auto">
          <table className="table stores-cards" aria-label="Lojas da cidade">
            <thead><tr><th />{mode !== "perto" ? <th>{mode === "misturada" ? "Destaque" : "Ordem"}</th> : null}<th>Loja</th><th>Situação</th><th /></tr></thead>
            <tbody>
              {shownOrder.map((id, i) => {
                const r = byId.get(id);
                if (!r) return null;
                return (
                  <tr key={id}>
                    <td className="c-sel"><input type="checkbox" checked={selected.has(id)} onChange={() => toggle(id)} aria-label={`Selecionar ${clean(r.name)}`} /></td>
                    {mode === "manual" ? (
                      <td className="num c-dest">
                        <span className="row-left gap-4">
                          <strong>{i + 1}º</strong>
                          <button className="btn sm" aria-label={`Subir ${clean(r.name)}`} disabled={i === 0} onClick={() => setOrder((o) => moveItem(o, i, -1))}><Ico name="cima" size={14} /></button>
                          <button className="btn sm" aria-label={`Descer ${clean(r.name)}`} disabled={i === order.length - 1} onClick={() => setOrder((o) => moveItem(o, i, 1))}><Ico name="baixo" size={14} /></button>
                        </span>
                      </td>
                    ) : mode === "misturada" ? (
                      <td className="c-dest">
                        <span className="row-left gap-4">
                          <label className="check" title={!featured.includes(id) && featured.length >= MAX_FEATURED_STORES ? `No máximo ${MAX_FEATURED_STORES} destaques` : undefined}>
                            <input type="checkbox" checked={featured.includes(id)} disabled={!featured.includes(id) && featured.length >= MAX_FEATURED_STORES}
                              onChange={() => toggleFeatured(id)} aria-label={`Destaque: ${clean(r.name)}`} />
                            {featured.includes(id) ? <strong>{i + 1}º</strong> : <span className="muted">automática</span>}
                          </label>
                          {featured.includes(id) ? <>
                            <button className="btn sm" aria-label={`Subir ${clean(r.name)}`} disabled={i === 0} onClick={() => moveShown(i, -1)}><Ico name="cima" size={14} /></button>
                            <button className="btn sm" aria-label={`Descer ${clean(r.name)}`} disabled={i >= featured.length - 1} onClick={() => moveShown(i, 1)}><Ico name="baixo" size={14} /></button>
                          </> : null}
                        </span>
                      </td>
                    ) : null}
                    <td className="c-store"><span className="cell-store has-cover"><span className="store-photo" aria-hidden>{r.cover_url ? <img className="cover" src={r.cover_url} alt="" loading="lazy" /> : null}{r.logo_url ? <img className="logo" src={r.logo_url} alt="" loading="lazy" /> : <span className="logo store-logo">{clean(r.name).charAt(0)}</span>}</span><span><strong>{clean(r.name)}</strong>{r.kanban_hidden.length ? <div className="muted small-up">kanban sem: {r.kanban_hidden.map((k) => KANBAN_HIDEABLE.find((x) => x.key === k)?.label ?? k).join(", ")}</div> : null}</span></span></td>
                    <td className="c-status"><StatusTag tone={r.status !== "ativa" ? "bad" : r.is_open && openNow(r) ? "ok" : "off"}>{r.status !== "ativa" ? STATUS[r.status] ?? r.status : !r.is_open ? "Fechada" : openNow(r) ? "Aberta" : "Fora do horário"}</StatusTag></td>
                    <td className="c-act">
                      <span className="cell-actions">
                        <button className="btn sm" onClick={() => setOpen({ id, kind: "divulgar" })}>Divulgar</button>
                        <RowMenu label={clean(r.name)} items={[
                          { label: "Kanban da loja", onClick: () => setOpen({ id, kind: "kanban" }) },
                          { label: "Copiar para outra cidade", onClick: () => setOpen({ id, kind: "copiar" }), hidden: !isAdmin },
                        ]} />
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

/** O cliente vê a loja aberta? Botão ligado e dentro do horário cadastrado (igual ao app). */
function openNow(r: { is_open: boolean; store_hours?: StoreHour[] | null }) {
  return isStoreOpenNow(r.store_hours ?? [], r.is_open);
}
