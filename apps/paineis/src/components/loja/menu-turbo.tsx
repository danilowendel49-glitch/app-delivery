"use client";

// MenuGen "Turbinar" (lote 10): auditoria do cardápio, reajuste de preço em lote com prévia e
// descrições escritas pela IA para a loja conferir. Nada é gravado sem a loja ver antes.
import {
  adjustPrice, AUDIT_LABEL, AUDIT_ORDER, auditMenu, formatBRL, parsePercentTenths, PRICE_ROUNDING, type PriceRounding,
} from "@app/shared";
import { useMemo, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { Drawer } from "./product-editor";

type Product = {
  id: string; name: string; description: string | null; price_cents: number; photo_url: string | null; active: boolean;
  category_id: string | null; option_groups: { options: { id: string }[] }[];
};
type Category = { id: string; name: string };
const MAX_DESCRIBE = 40;

export function MenuTurbo({ storeId, products, categories, onOpen, onClose, onSaved }: {
  storeId: string; products: Product[]; categories: Category[];
  onOpen: (id: string) => void; onClose: () => void; onSaved: () => void;
}) {
  const [tab, setTab] = useState<"auditoria" | "precos" | "descricoes">("auditoria");
  return (
    <Drawer onClose={onClose} wide>
      <div className="row">
        <h2 className="h1" style={{ fontSize: 22 }}>Turbinar cardápio</h2>
        <button className="btn sm" onClick={onClose}>Fechar</button>
      </div>
      <div className="seg">
        <button className={tab === "auditoria" ? "on" : ""} onClick={() => setTab("auditoria")}>Conferir cardápio</button>
        <button className={tab === "precos" ? "on" : ""} onClick={() => setTab("precos")}>Reajustar preços</button>
        <button className={tab === "descricoes" ? "on" : ""} onClick={() => setTab("descricoes")}>Descrições com IA</button>
      </div>
      {tab === "auditoria" ? <Audit products={products} categories={categories} onOpen={onOpen} />
        : tab === "precos" ? <BulkPrice storeId={storeId} products={products} categories={categories} onSaved={onSaved} />
        : <Descriptions storeId={storeId} products={products} categories={categories} onSaved={onSaved} />}
    </Drawer>
  );
}

const hasChoices = (p: Product) => p.option_groups.some((g) => g.options.length > 0);

function Audit({ products, categories, onOpen }: { products: Product[]; categories: Category[]; onOpen: (id: string) => void }) {
  const audit = useMemo(() => auditMenu(products.map((p) => ({ ...p, has_choices: hasChoices(p) }))), [products]);
  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? "Sem categoria";
  return (
    <>
      <div className="kpis" style={{ marginTop: 0 }}>
        <div className="card kpi"><p>Nota do cardápio</p><strong className={audit.score < 70 ? "warn-text" : "ok-text"}>{audit.score}</strong><p>de 100, nos {audit.total} produtos ativos</p></div>
        {AUDIT_ORDER.filter((k) => audit.byIssue[k] > 0).slice(0, 3).map((k) => (
          <div key={k} className="card kpi"><p>{AUDIT_LABEL[k]}</p><strong>{audit.byIssue[k]}</strong></div>
        ))}
      </div>
      <p className="muted small-up" style={{ margin: 0 }}>Produto com foto e descrição vende mais. Comece pelos de cima: são os que mais pesam para o cliente.</p>
      {audit.rows.length === 0 ? <p className="ok-msg">Tudo certo: todos os produtos ativos têm preço, foto e descrição.</p> : (
        <table className="table">
          <thead><tr><th>Produto</th><th>O que falta</th><th></th></tr></thead>
          <tbody>
            {audit.rows.map(({ product: p, issues }) => (
              <tr key={p.id}>
                <td><strong>{p.name}</strong><div className="muted small-up">{catName(p.category_id)} · {formatBRL(p.price_cents)}</div></td>
                <td>{issues.map((i) => <span key={i} className="tag" style={{ marginRight: 4, background: "#fef3c7", color: "#92400e" }}>{AUDIT_LABEL[i]}</span>)}</td>
                <td><button className="btn sm" onClick={() => onOpen(p.id)}>Abrir</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function BulkPrice({ storeId, products, categories, onSaved }: { storeId: string; products: Product[]; categories: Category[]; onSaved: () => void }) {
  const [category, setCategory] = useState("todas");
  const [pct, setPct] = useState("");
  const [rounding, setRounding] = useState<PriceRounding>("nenhum");
  const [skip, setSkip] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const tenths = parsePercentTenths(pct);
  const scope = products.filter((p) => p.active && p.price_cents > 0 && (category === "todas" || p.category_id === category));
  const preview = tenths == null ? [] : scope.map((p) => ({ p, next: adjustPrice(p.price_cents, tenths, rounding) })).filter((x) => x.next !== x.p.price_cents);
  const chosen = preview.filter((x) => !skip.includes(x.p.id));

  const apply = async () => {
    setBusy(true);
    setMsg(null);
    const db = getSupabase();
    let done = 0;
    for (const { p, next } of chosen) {
      const { error } = await db.from("products").update({ price_cents: next }).eq("id", p.id).eq("store_id", storeId);
      if (error) { setBusy(false); return setMsg({ ok: false, text: `Parou em ${p.name}: ${error.message}. ${done} já foram atualizados.` }); }
      done++;
    }
    setBusy(false);
    setMsg({ ok: true, text: `${done} ${done === 1 ? "preço atualizado" : "preços atualizados"}. Os pedidos já feitos não mudam.` });
    setPct("");
    onSaved();
  };

  return (
    <>
      <div className="fields-3">
        <label className="field">Categoria
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="todas">Todas</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="field">Reajuste (%)
          <input value={pct} inputMode="decimal" placeholder="Ex.: 10 ou -5" onChange={(e) => { setPct(e.target.value); setMsg(null); }} />
        </label>
        <label className="field">Arredondar
          <select value={rounding} onChange={(e) => setRounding(e.target.value as PriceRounding)}>
            {PRICE_ROUNDING.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
      </div>
      <p className="muted small-up" style={{ margin: 0 }}>De −50% a +100%. Produto com preço só nas escolhas (pizza por tamanho, por exemplo) fica de fora: ajuste as opções dentro do produto.</p>
      {pct && tenths == null ? <p className="error">Percentual inválido. Use um número de −50 a 100, como 10 ou 7,5.</p> : null}
      {tenths != null ? (
        preview.length === 0 ? <p className="muted">Nenhum preço muda com esse reajuste.</p> : (
          <table className="table">
            <thead><tr><th></th><th>Produto</th><th>Hoje</th><th>Novo</th></tr></thead>
            <tbody>
              {preview.map(({ p, next }) => (
                <tr key={p.id}>
                  <td><input type="checkbox" aria-label={`Reajustar ${p.name}`} checked={!skip.includes(p.id)}
                    onChange={(e) => setSkip(e.target.checked ? skip.filter((x) => x !== p.id) : [...skip, p.id])} /></td>
                  <td>{p.name}</td><td className="price">{formatBRL(p.price_cents)}</td><td className="price"><strong>{formatBRL(next)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      ) : null}
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
      <div className="row">
        <span />
        <button className="btn primary" disabled={busy || chosen.length === 0} onClick={apply}>
          {busy ? "Salvando…" : chosen.length ? `Atualizar ${chosen.length} ${chosen.length === 1 ? "preço" : "preços"}` : "Nada para atualizar"}
        </button>
      </div>
    </>
  );
}

function Descriptions({ storeId, products, categories, onSaved }: { storeId: string; products: Product[]; categories: Category[]; onSaved: () => void }) {
  const missing = products.filter((p) => p.active && !(p.description ?? "").trim());
  const [drafts, setDrafts] = useState<{ id: string; name: string; text: string; keep: boolean }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [simulated, setSimulated] = useState(false);
  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? "";

  const write = async () => {
    setBusy(true);
    setMsg(null);
    const batch = missing.slice(0, MAX_DESCRIBE);
    const { data, error } = await getSupabase().functions.invoke("importar-cardapio", {
      body: {
        store_id: storeId, mode: "descricoes",
        products: batch.map((p) => ({ id: p.id, name: p.name, category: catName(p.category_id), choices: "" })),
      },
    });
    setBusy(false);
    if (error) {
      const detail = await (error as { context?: Response }).context?.json?.().catch(() => null);
      return setMsg({ ok: false, text: typeof detail?.error === "string" ? detail.error : "Não foi possível escrever agora. Tente de novo." });
    }
    const list = (data?.descriptions ?? []) as { id: string; description: string }[];
    setSimulated(data?.simulated === true);
    setDrafts(batch.map((p) => ({ id: p.id, name: p.name, text: list.find((d) => d.id === p.id)?.description ?? "", keep: true })).filter((d) => d.text));
  };

  const save = async () => {
    setBusy(true);
    const db = getSupabase();
    const chosen = (drafts ?? []).filter((d) => d.keep && d.text.trim());
    for (const d of chosen) {
      const { error } = await db.from("products").update({ description: d.text.trim().slice(0, 280) }).eq("id", d.id).eq("store_id", storeId);
      if (error) { setBusy(false); return setMsg({ ok: false, text: `Parou em ${d.name}: ${error.message}` }); }
    }
    setBusy(false);
    setDrafts(null);
    setMsg({ ok: true, text: `${chosen.length} ${chosen.length === 1 ? "descrição salva" : "descrições salvas"}.` });
    onSaved();
  };

  if (!drafts) {
    return (
      <>
        <p style={{ margin: 0 }}>
          {missing.length === 0 ? "Todos os produtos ativos já têm descrição." : `${missing.length} ${missing.length === 1 ? "produto está" : "produtos estão"} sem descrição.`}
          {missing.length > MAX_DESCRIBE ? ` A IA escreve ${MAX_DESCRIBE} por vez.` : ""}
        </p>
        <p className="muted small-up" style={{ margin: 0 }}>A IA escreve uma frase curta a partir do nome e da categoria, sem inventar ingrediente nem tamanho. Você confere e corrige cada uma antes de salvar. Conta como uma leitura no limite do dia.</p>
        {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
        <div className="row"><span /><button className="btn primary" disabled={busy || missing.length === 0} onClick={write}>{busy ? "Escrevendo…" : "Escrever descrições"}</button></div>
      </>
    );
  }
  return (
    <>
      {simulated ? <div className="tip"><strong>Descrições de exemplo</strong><span>A chave da inteligência artificial ainda não foi colocada, então estes textos são só um exemplo.</span></div> : null}
      {drafts.map((d) => (
        <div key={d.id} className="group-box">
          <label className="check"><input type="checkbox" checked={d.keep} onChange={(e) => setDrafts(drafts.map((x) => (x.id === d.id ? { ...x, keep: e.target.checked } : x)))} /> <strong>{d.name}</strong></label>
          <textarea value={d.text} maxLength={280} rows={2} aria-label={`Descrição de ${d.name}`}
            onChange={(e) => setDrafts(drafts.map((x) => (x.id === d.id ? { ...x, text: e.target.value } : x)))} />
        </div>
      ))}
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
      <div className="row">
        <button className="btn" disabled={busy} onClick={() => setDrafts(null)}>Descartar</button>
        <button className="btn primary" disabled={busy || !drafts.some((d) => d.keep)} onClick={save}>
          {busy ? "Salvando…" : `Salvar ${drafts.filter((d) => d.keep).length} descrições`}
        </button>
      </div>
    </>
  );
}
