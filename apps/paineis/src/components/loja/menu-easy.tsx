"use client";

import {
  MENU_KITS, PIZZA_MAX_FLAVORS, describeGroupRule, formatBRL, kitPlan, kitsForSegments, pizzaConfigProblems, pizzaKey, plural, starterPizzaConfig,
  type MenuKit, type OptionPricing, type OptionSetDraft, type PizzaConfig,
} from "@app/shared";
import { useEffect, useMemo, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { MoneyInput } from "./money-input";
import { Drawer } from "./product-editor";

/** Mensagem do banco já em português (regra de negócio) ou uma genérica. */
const dbMessage = (e: { message: string } | null, fallback: string) =>
  e && /[çãõéêíóú]/i.test(e.message) && e.message.length < 160 ? e.message : fallback;

export type MiniProduct = { id: string; name: string; price_cents: number; category_id: string | null; active: boolean; option_groups: { set_id: string | null }[] };
export type MiniCategory = { id: string; name: string; parent_id: string | null; pizza_config: unknown };

// ---------------------------------------------------------------------------
// Complementos prontos
// ---------------------------------------------------------------------------
type SetItem = { id: string; name: string; description: string | null; price_cents: number; active: boolean; isNew?: boolean };
type OptionSet = { id: string; name: string; min_choices: number; max_choices: number; required: boolean; pricing: OptionPricing; items: SetItem[]; isNew?: boolean };

const PRICING_TEXT: Record<OptionPricing, string> = {
  soma: "Soma o preço de cada opção (adicionais)",
  maior: "Vale a opção mais cara (pizza meio a meio pelo maior)",
  media: "Vale a média das opções (pizza meio a meio pela média)",
};
const newItem = (name = ""): SetItem => ({ id: crypto.randomUUID(), name, description: null, price_cents: 0, active: true, isNew: true });
const fromDraft = (d: OptionSetDraft): OptionSet => ({
  id: crypto.randomUUID(), name: d.name, min_choices: d.min, max_choices: d.max, required: d.min > 0, pricing: d.pricing, isNew: true,
  items: d.items.map((i) => ({ ...newItem(i.name), description: i.description ?? null })),
});

export async function loadOptionSets(storeId: string): Promise<OptionSet[]> {
  const { data } = await getSupabase().from("option_sets")
    .select("id, name, min_choices, max_choices, required, pricing, position, option_set_items(id, name, description, price_cents, active, position)")
    .eq("store_id", storeId).order("position");
  return (data ?? []).map(({ option_set_items, ...s }) => ({ ...s, items: [...option_set_items].sort((a, b) => a.position - b.position) }));
}

async function saveSet(storeId: string, s: OptionSet) {
  return getSupabase().rpc("store_save_option_set", {
    data: {
      id: s.isNew ? null : s.id, store_id: storeId, name: s.name.trim(), min_choices: s.required ? Math.max(1, s.min_choices) : s.min_choices,
      max_choices: s.max_choices, required: s.required, pricing: s.pricing,
      items: s.items.map((i) => ({ id: i.isNew ? null : i.id, name: i.name.trim(), description: i.description?.trim() || null, price_cents: i.price_cents, active: i.active })),
    },
  });
}

/** Gaveta dos complementos prontos: cria uma vez, usa em vários produtos, muda em um lugar só. */
export function OptionSetsDrawer({ storeId, products, categories, segmentNames, onClose, onChanged }: {
  storeId: string; products: MiniProduct[]; categories: MiniCategory[]; segmentNames: string[];
  onClose: () => void; onChanged: () => void;
}) {
  const db = getSupabase();
  const [sets, setSets] = useState<OptionSet[] | null>(null);
  const [editing, setEditing] = useState<OptionSet | null>(null);
  const [picking, setPicking] = useState<OptionSet | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let on = true;
    loadOptionSets(storeId).then((s) => on && setSets(s));
    return () => { on = false; };
  }, [storeId, version]);

  const usedBy = (setId: string) => products.filter((p) => p.option_groups.some((g) => g.set_id === setId));
  const starters = useMemo(() => {
    const kits = kitsForSegments(segmentNames);
    const names = new Set((sets ?? []).map((s) => s.name.toLowerCase()));
    return kits.flatMap((k) => k.sets).filter((d, i, all) => !names.has(d.name.toLowerCase()) && all.findIndex((x) => x.name === d.name) === i).slice(0, 6);
  }, [segmentNames, sets]);

  if (editing) {
    return (
      <OptionSetEditor storeId={storeId} value={editing} usedCount={editing.isNew ? 0 : usedBy(editing.id).length}
        onCancel={() => setEditing(null)}
        onSaved={(saved, wasNew) => {
          setEditing(null);
          setVersion((v) => v + 1);
          onChanged();
          if (wasNew) setPicking(saved);
          else setNotice(`"${saved.name}" salvo. ${usedBy(saved.id).length ? `Mudou também em ${plural(usedBy(saved.id).length, "produto", "produtos")}.` : ""}`);
        }}
        onDeleted={() => { setEditing(null); setVersion((v) => v + 1); onChanged(); }} />
    );
  }
  if (picking) {
    return (
      <ProductPicker title={`Em quais produtos entra "${picking.name}"?`} products={products} categories={categories}
        initial={usedBy(picking.id).map((p) => p.id)}
        onCancel={() => setPicking(null)}
        onSave={async (ids) => {
          const before = usedBy(picking.id).map((p) => p.id);
          const add = ids.filter((id) => !before.includes(id));
          const remove = before.filter((id) => !ids.includes(id));
          if (add.length) {
            const { error } = await db.rpc("store_apply_option_set", { set_id: picking.id, product_ids: add });
            if (error) return dbMessage(error, "Não foi possível colocar nos produtos. Tente de novo.");
          }
          if (remove.length) {
            const { error } = await db.rpc("store_remove_option_set", { set_id: picking.id, product_ids: remove });
            if (error) return dbMessage(error, "Não foi possível tirar dos produtos. Tente de novo.");
          }
          setNotice(`"${picking.name}" agora está em ${plural(ids.length, "produto", "produtos")}.`);
          setPicking(null);
          onChanged();
          return null;
        }} />
    );
  }

  return (
    <Drawer onClose={onClose}>
      <div className="row">
        <h2 className="h1" style={{ fontSize: 22 }}>Complementos prontos</h2>
        <button className="btn sm" onClick={onClose}>Fechar</button>
      </div>
      <p className="muted" style={{ margin: 0 }}>
        Crie uma vez blocos como &quot;Adicionais&quot;, &quot;Borda&quot; ou &quot;Escolha a bebida&quot; e coloque em vários produtos.
        Mudou um preço aqui, muda em todos os produtos que usam.
      </p>
      {notice && <p className="muted" role="status" style={{ margin: 0 }}>{notice}</p>}
      <button className="btn primary" onClick={() => setEditing({ ...fromDraft({ name: "", min: 0, max: 3, pricing: "soma", items: [] }), items: [newItem()] })}>+ Novo complemento pronto</button>
      {starters.length > 0 && (
        <div className="row-left" style={{ flexWrap: "wrap" }} data-testid="set-starters">
          <span className="muted small-up">Comuns no seu ramo:</span>
          {starters.map((d) => <button key={d.name} className="chip" onClick={() => setEditing(fromDraft(d))}>+ {d.name}</button>)}
        </div>
      )}
      {sets == null ? <p className="muted">Carregando…</p> : sets.length === 0 ? (
        <p className="empty">Nenhum complemento pronto ainda.</p>
      ) : sets.map((s) => {
        const used = usedBy(s.id);
        return (
          <div key={s.id} className="group-box" data-testid="option-set">
            <div className="row">
              <div>
                <strong>{s.name}</strong>
                <div className="muted small-up">{describeGroupRule({ min: s.min_choices, max: s.max_choices, required: s.required })}</div>
              </div>
              <span className="tag" style={{ background: used.length ? "#dcfce7" : "#f1f1f4", color: used.length ? "#166534" : "#5c5c66" }}>
                {used.length ? `em ${plural(used.length, "produto", "produtos")}` : "em nenhum produto"}
              </span>
            </div>
            <div className="muted small-up">
              {s.items.map((i) => `${i.name}${i.price_cents > 0 ? ` (+ ${formatBRL(i.price_cents)})` : ""}${i.active ? "" : " (esgotado)"}`).join(" · ")}
            </div>
            <div className="row-left">
              <button className="btn sm" onClick={() => setEditing(s)}>Editar</button>
              <button className="btn sm primary" onClick={() => setPicking(s)}>Escolher produtos</button>
            </div>
          </div>
        );
      })}
    </Drawer>
  );
}

function OptionSetEditor({ storeId, value, usedCount, onCancel, onSaved, onDeleted }: {
  storeId: string; value: OptionSet; usedCount: number;
  onCancel: () => void; onSaved: (s: OptionSet, wasNew: boolean) => void; onDeleted: () => void;
}) {
  const [s, setS] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setItem = (i: number, patch: Partial<SetItem>) => setS({ ...s, items: s.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const free = s.pricing === "soma" && s.items.length > 0 && s.items.every((i) => i.price_cents === 0);

  async function save() {
    if (!s.name.trim()) return setError("Dê um nome ao complemento.");
    if (s.items.length === 0 || s.items.some((i) => !i.name.trim())) return setError("Toda opção precisa de um nome.");
    const min = s.required ? Math.max(1, s.min_choices) : s.min_choices;
    if (s.max_choices < 1 || s.max_choices < min) return setError("O máximo precisa ser maior ou igual ao mínimo.");
    setBusy(true);
    setError(null);
    const { data, error: e } = await saveSet(storeId, s);
    setBusy(false);
    if (e || !data) return setError(dbMessage(e, "Não foi possível salvar. Confira a internet e tente de novo."));
    onSaved({ ...s, id: data, isNew: false }, Boolean(s.isNew));
  }

  async function remove() {
    if (!window.confirm(`Apagar "${s.name}"? ${usedCount ? `Os ${usedCount} produtos que usam continuam com o bloco, mas ele não muda mais junto.` : ""}`)) return;
    setBusy(true);
    const { error: e } = await getSupabase().from("option_sets").delete().eq("id", s.id);
    setBusy(false);
    if (e) return setError("Não foi possível apagar.");
    onDeleted();
  }

  return (
    <Drawer onClose={onCancel}>
      <div className="row">
        <h2 className="h1" style={{ fontSize: 22 }}>{s.isNew ? "Novo complemento pronto" : "Editar complemento pronto"}</h2>
        <button className="btn sm" onClick={onCancel}>Voltar</button>
      </div>
      {usedCount > 0 && <div className="tip"><strong>Usado em {plural(usedCount, "produto", "produtos")}</strong><span>O que você mudar aqui muda em todos eles ao salvar.</span></div>}
      <label className="field">Nome que o cliente vê
        <input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} placeholder="Ex.: Adicionais, Escolha a bebida, Borda" maxLength={60} autoFocus />
      </label>
      <div className="fields-3">
        <label className="field">Mínimo
          <input inputMode="numeric" value={s.min_choices} aria-label="Mínimo de escolhas"
                 onChange={(e) => { const v = Number(e.target.value.replace(/\D/g, "") || 0); setS({ ...s, min_choices: v, required: v > 0 }); }} />
        </label>
        <label className="field">Máximo
          <input inputMode="numeric" value={s.max_choices} aria-label="Máximo de escolhas" onChange={(e) => setS({ ...s, max_choices: Number(e.target.value.replace(/\D/g, "") || 0) })} />
        </label>
        <label className="check" style={{ alignSelf: "end", paddingBottom: 10 }}>
          <input type="checkbox" checked={s.required} onChange={(e) => setS({ ...s, required: e.target.checked, min_choices: e.target.checked ? Math.max(1, s.min_choices) : 0 })} />
          Obrigatório
        </label>
      </div>
      <label className="field">Preço das opções
        <select value={s.pricing} onChange={(e) => setS({ ...s, pricing: e.target.value as OptionPricing })}>
          {(Object.keys(PRICING_TEXT) as OptionPricing[]).map((k) => <option key={k} value={k}>{PRICING_TEXT[k]}</option>)}
        </select>
      </label>
      <p className="muted" style={{ margin: 0, fontSize: 12 }}>O cliente vê: {describeGroupRule({ min: s.min_choices, max: s.max_choices, required: s.required })}</p>
      <div className="group-box">
        {s.items.map((i, idx) => (
          <div key={i.id} style={{ display: "grid", gap: 6 }}>
            <div className="option-row">
              <input value={i.name} placeholder="Opção" aria-label="Nome da opção" maxLength={80} onChange={(e) => setItem(idx, { name: e.target.value })} />
              <MoneyInput value={i.price_cents} label={`Preço de ${i.name || "opção"}`} onChange={(v) => setItem(idx, { price_cents: v ?? 0 })} />
              <label className="check" title="Disponível (desmarque quando acabar)">
                <input type="checkbox" checked={i.active} aria-label={`${i.name || "Opção"} disponível`} onChange={(e) => setItem(idx, { active: e.target.checked })} />
              </label>
              <button className="btn sm danger" aria-label="Remover opção" onClick={() => setS({ ...s, items: s.items.filter((_, j) => j !== idx) })}>×</button>
            </div>
            <input className="input" value={i.description ?? ""} placeholder="Texto curto (opcional), ex.: 150 g, 350 ml" aria-label="Descrição da opção" maxLength={200}
                   style={{ fontSize: 13, padding: "6px 10px", border: "1px solid #ececf0", borderRadius: 8 }} onChange={(e) => setItem(idx, { description: e.target.value })} />
          </div>
        ))}
        <button className="btn sm" onClick={() => setS({ ...s, items: [...s.items, newItem()] })}>+ Opção</button>
      </div>
      {free && <p className="muted" style={{ margin: 0 }}>Todas as opções estão em R$ 0,00 e saem grátis para o cliente. Se alguma é paga, coloque o preço.</p>}
      {error && <p className="error">{error}</p>}
      <div className="row">
        {!s.isNew ? <button className="btn danger" onClick={remove} disabled={busy}>Apagar</button> : <span />}
        <button className="btn primary" onClick={save} disabled={busy}>{busy ? "Salvando…" : s.isNew ? "Salvar e escolher os produtos" : "Salvar"}</button>
      </div>
    </Drawer>
  );
}

/** Lista de produtos por categoria, com marcar a categoria inteira de uma vez. */
function ProductPicker({ title, products, categories, initial, onCancel, onSave }: {
  title: string; products: MiniProduct[]; categories: MiniCategory[]; initial: string[];
  onCancel: () => void; onSave: (ids: string[]) => Promise<string | null>;
}) {
  const [picked, setPicked] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const groups = [
    ...categories.map((c) => ({ id: c.id, name: c.name, items: products.filter((p) => p.category_id === c.id) })),
    { id: "none", name: "Sem categoria", items: products.filter((p) => !p.category_id || !categories.some((c) => c.id === p.category_id)) },
  ].filter((g) => g.items.length > 0);
  return (
    <Drawer onClose={onCancel}>
      <div className="row">
        <h2 className="h1" style={{ fontSize: 22 }}>{title}</h2>
        <button className="btn sm" onClick={onCancel}>Voltar</button>
      </div>
      {groups.length === 0 && <p className="empty">Cadastre os produtos primeiro. Depois volte aqui para colocar o complemento neles.</p>}
      {groups.map((g) => {
        const all = g.items.every((p) => picked.includes(p.id));
        return (
          <div key={g.id} className="group-box">
            <label className="check"><input type="checkbox" checked={all} aria-label={`Marcar toda a categoria ${g.name}`}
                   onChange={(e) => setPicked(e.target.checked ? [...new Set([...picked, ...g.items.map((p) => p.id)])] : picked.filter((id) => !g.items.some((p) => p.id === id)))} />
              <strong>{g.name}</strong></label>
            {g.items.map((p) => (
              <label key={p.id} className="check" style={{ paddingLeft: 24, fontWeight: 500 }}>
                <input type="checkbox" checked={picked.includes(p.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((id) => id !== p.id))} />
                {p.name} <span className="muted">· {formatBRL(p.price_cents)}</span>
              </label>
            ))}
          </div>
        );
      })}
      {error && <p className="error">{error}</p>}
      <div className="row">
        <span className="muted">{plural(picked.length, "produto marcado", "produtos marcados")}</span>
        <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); const e = await onSave(picked); setBusy(false); setError(e); }}>{busy ? "Salvando…" : "Salvar"}</button>
      </div>
    </Drawer>
  );
}

// ---------------------------------------------------------------------------
// Assistente de pizzaria
// ---------------------------------------------------------------------------
function asPizzaConfig(raw: unknown): PizzaConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Partial<PizzaConfig>;
  if (!Array.isArray(c.sizes) || !Array.isArray(c.flavors)) return null;
  return { pricing: c.pricing === "media" ? "media" : "maior", sizes: c.sizes, flavors: c.flavors, crusts: c.crusts ?? [], doughs: c.doughs ?? [] };
}

/** Tabela única de sabores x tamanhos, como as pizzarias já fazem no papel. */
export function PizzaWizard({ category, onClose, onSaved }: { category: MiniCategory; onClose: () => void; onSaved: (msg: string) => void }) {
  const [c, setC] = useState<PizzaConfig>(() => asPizzaConfig(category.pizza_config) ?? starterPizzaConfig());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problems = pizzaConfigProblems(c);
  const keys = (list: { key: string }[]) => list.map((x) => x.key);
  const setPrice = <T extends { prices: Record<string, number> }>(x: T, size: string, v: number | null): T => {
    const prices = { ...x.prices };
    if (v == null) delete prices[size];
    else prices[size] = v;
    return { ...x, prices };
  };

  async function save() {
    if (problems.length) return setError(`Falta: ${problems.join("; ")}.`);
    setBusy(true);
    setError(null);
    const clean: PizzaConfig = {
      ...c,
      sizes: c.sizes.map((s) => ({ ...s, name: s.name.trim() })),
      flavors: c.flavors.map((f) => ({ ...f, name: f.name.trim(), description: f.description?.trim() || undefined })),
      crusts: c.crusts.map((x) => ({ ...x, name: x.name.trim() })),
      doughs: c.doughs.map((x) => ({ ...x, name: x.name.trim() })),
    };
    const { data, error: e } = await getSupabase().rpc("store_save_pizza_menu", { category_id: category.id, config: clean });
    setBusy(false);
    if (e) return setError(dbMessage(e, "Não foi possível salvar. Confira a internet e tente de novo."));
    onSaved(`${plural(Number(data ?? 0), "pizza montada", "pizzas montadas")} em "${category.name}", com ${plural(c.flavors.length, "sabor", "sabores")}.`);
  }

  const cell = { padding: "6px 4px", borderBottom: "1px solid #ececf0", verticalAlign: "top" as const };
  const small = { fontSize: 13, padding: "7px 8px", border: "1px solid #dcdce1", borderRadius: 8, width: "100%" };

  return (
    <Drawer onClose={onClose} wide>
      <div className="row">
        <h2 className="h1" style={{ fontSize: 22 }}>Montar pizzas · {category.name}</h2>
        <button className="btn sm" onClick={onClose}>Fechar</button>
      </div>
      <p className="muted" style={{ margin: 0 }}>
        Cadastre os tamanhos, os sabores com o preço de cada tamanho, as massas e as bordas. O app monta uma pizza por tamanho e o cliente escolhe os sabores, a massa e a borda.
      </p>

      <div className="group-box">
        <strong>Pizza de mais de um sabor</strong>
        <label className="check"><input type="radio" name="pizza-regra" checked={c.pricing === "maior"} onChange={() => setC({ ...c, pricing: "maior" })} />Cobra pelo sabor mais caro</label>
        <label className="check"><input type="radio" name="pizza-regra" checked={c.pricing === "media"} onChange={() => setC({ ...c, pricing: "media" })} />Cobra pela média dos sabores</label>
      </div>

      <div className="group-box" data-testid="pizza-sizes">
        <strong>Tamanhos</strong>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead><tr><th style={cell}>Nome</th><th style={cell}>Pedaços</th><th style={cell}>Até quantos sabores</th><th style={cell} /></tr></thead>
          <tbody>
            {c.sizes.map((s, i) => (
              <tr key={s.key}>
                <td style={cell}><input style={small} value={s.name} aria-label="Nome do tamanho" maxLength={30} onChange={(e) => setC({ ...c, sizes: c.sizes.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} /></td>
                <td style={{ ...cell, width: 90 }}><input style={small} inputMode="numeric" value={s.slices} aria-label={`Pedaços da ${s.name}`}
                       onChange={(e) => setC({ ...c, sizes: c.sizes.map((x, j) => (j === i ? { ...x, slices: Math.min(32, Number(e.target.value.replace(/\D/g, "")) || 1) } : x)) })} /></td>
                <td style={{ ...cell, width: 150 }}>
                  <select style={small} value={s.max_flavors} aria-label={`Sabores da ${s.name}`} onChange={(e) => setC({ ...c, sizes: c.sizes.map((x, j) => (j === i ? { ...x, max_flavors: Number(e.target.value) } : x)) })}>
                    {Array.from({ length: PIZZA_MAX_FLAVORS }, (_, k) => k + 1).map((n) => <option key={n} value={n}>{n === 1 ? "1 sabor" : `até ${n} sabores`}</option>)}
                  </select>
                </td>
                <td style={{ ...cell, width: 40 }}><button className="btn sm danger" aria-label={`Tirar o tamanho ${s.name}`} onClick={() => setC({ ...c, sizes: c.sizes.filter((_, j) => j !== i) })}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {c.sizes.length < 8 && <button className="btn sm" onClick={() => setC({ ...c, sizes: [...c.sizes, { key: pizzaKey(`tamanho ${c.sizes.length + 1}`, keys(c.sizes)), name: "", slices: 8, max_flavors: 2 }] })}>+ Tamanho</button>}
      </div>

      <div className="group-box" data-testid="pizza-flavors" style={{ overflowX: "auto" }}>
        <strong>Sabores e preços</strong>
        <span className="muted small-up">Deixe vazio o tamanho em que o sabor não é vendido. Desmarque &quot;Tem&quot; quando o sabor acabar.</span>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 520 }}>
          <thead><tr><th style={cell}>Sabor</th>{c.sizes.map((s) => <th key={s.key} style={{ ...cell, width: 96 }}>{s.name || "Tamanho"}</th>)}<th style={{ ...cell, width: 40 }}>Tem</th><th style={cell} /></tr></thead>
          <tbody>
            {c.flavors.map((f, i) => (
              <tr key={f.key} style={{ opacity: f.active === false ? 0.55 : 1 }}>
                <td style={cell}>
                  <input style={{ ...small, fontWeight: 700 }} value={f.name} aria-label="Nome do sabor" maxLength={80} onChange={(e) => setC({ ...c, flavors: c.flavors.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                  <input style={{ ...small, marginTop: 4, fontSize: 12 }} value={f.description ?? ""} placeholder="Ingredientes (opcional)" aria-label={`Ingredientes de ${f.name}`} maxLength={200}
                         onChange={(e) => setC({ ...c, flavors: c.flavors.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })} />
                </td>
                {c.sizes.map((s) => (
                  <td key={s.key} style={cell}>
                    <MoneyInput value={f.prices[s.key] ?? null} placeholder="—" label={`Preço ${f.name || "sabor"} ${s.name}`}
                                onChange={(v) => setC({ ...c, flavors: c.flavors.map((x, j) => (j === i ? setPrice(x, s.key, v) : x)) })} />
                  </td>
                ))}
                <td style={cell}><input type="checkbox" checked={f.active !== false} aria-label={`${f.name} disponível`} onChange={(e) => setC({ ...c, flavors: c.flavors.map((x, j) => (j === i ? { ...x, active: e.target.checked } : x)) })} /></td>
                <td style={cell}><button className="btn sm danger" aria-label={`Tirar o sabor ${f.name}`} onClick={() => setC({ ...c, flavors: c.flavors.filter((_, j) => j !== i) })}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="btn sm" onClick={() => setC({ ...c, flavors: [...c.flavors, { key: pizzaKey(`sabor ${c.flavors.length + 1}`, keys(c.flavors)), name: "", prices: {} }] })}>+ Sabor</button>
      </div>

      <div className="group-box" style={{ overflowX: "auto" }} data-testid="pizza-crusts">
        <strong>Bordas (opcional para o cliente)</strong>
        <span className="muted small-up">Preço da borda em cada tamanho. Vazio = não tem a borda nesse tamanho. Borda grátis: coloque 0,00.</span>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 520 }}>
          <thead><tr><th style={cell}>Borda</th>{c.sizes.map((s) => <th key={s.key} style={{ ...cell, width: 96 }}>{s.name || "Tamanho"}</th>)}<th style={{ ...cell, width: 40 }} /></tr></thead>
          <tbody>
            {c.crusts.map((x, i) => (
              <tr key={x.key}>
                <td style={cell}><input style={small} value={x.name} aria-label="Nome da borda" maxLength={80} onChange={(e) => setC({ ...c, crusts: c.crusts.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)) })} /></td>
                {c.sizes.map((s) => (
                  <td key={s.key} style={cell}>
                    <MoneyInput value={x.prices[s.key] ?? null} placeholder="—" label={`Borda ${x.name} ${s.name}`}
                                onChange={(v) => setC({ ...c, crusts: c.crusts.map((y, j) => (j === i ? setPrice(y, s.key, v) : y)) })} />
                  </td>
                ))}
                <td style={cell}><button className="btn sm danger" aria-label={`Tirar a borda ${x.name}`} onClick={() => setC({ ...c, crusts: c.crusts.filter((_, j) => j !== i) })}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="btn sm" onClick={() => setC({ ...c, crusts: [...c.crusts, { key: pizzaKey(`borda ${c.crusts.length + 1}`, keys(c.crusts)), name: "", prices: {} }] })}>+ Borda</button>
      </div>
        <div className="group-box">
          <strong>Massas (o cliente escolhe uma)</strong>
          {c.doughs.map((x, i) => (
            <div key={x.key} className="option-row">
              <input value={x.name} aria-label="Nome da massa" maxLength={80} onChange={(e) => setC({ ...c, doughs: c.doughs.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)) })} />
              <MoneyInput value={x.price_cents} label={`Preço da massa ${x.name}`} onChange={(v) => setC({ ...c, doughs: c.doughs.map((y, j) => (j === i ? { ...y, price_cents: v ?? 0 } : y)) })} />
              <span />
              <button className="btn sm danger" aria-label={`Tirar a massa ${x.name}`} onClick={() => setC({ ...c, doughs: c.doughs.filter((_, j) => j !== i) })}>×</button>
            </div>
          ))}
          <button className="btn sm" onClick={() => setC({ ...c, doughs: [...c.doughs, { key: pizzaKey(`massa ${c.doughs.length + 1}`, keys(c.doughs)), name: "", price_cents: 0 }] })}>+ Massa</button>
        </div>

      <div className="group-box" data-testid="pizza-preview">
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>Como o cliente vai ver</p>
        {c.sizes.map((s) => {
          const prices = c.flavors.filter((f) => f.active !== false && Number.isInteger(f.prices[s.key])).map((f) => f.prices[s.key]!);
          return (
            <div key={s.key} className="row">
              <div><strong>Pizza {s.name || "…"}</strong><div className="muted small-up">{s.slices} pedaços · {s.max_flavors > 1 ? `até ${s.max_flavors} sabores` : "1 sabor"} · {plural(prices.length, "sabor", "sabores")}</div></div>
              <strong>{prices.length ? `a partir de ${formatBRL(Math.min(...prices))}` : "sem preço"}</strong>
            </div>
          );
        })}
      </div>

      {problems.length > 0 && <p className="muted" style={{ margin: 0 }}>Para salvar, falta: {problems.join("; ")}.</p>}
      {error && <p className="error">{error}</p>}
      <div className="row">
        <span className="muted small-up">Pedidos antigos continuam com o nome e o preço da época.</span>
        <button className="btn primary" onClick={save} disabled={busy || problems.length > 0}>{busy ? "Montando…" : "Salvar pizzas"}</button>
      </div>
    </Drawer>
  );
}

// ---------------------------------------------------------------------------
// Modelo do ramo
// ---------------------------------------------------------------------------
export function KitDrawer({ storeId, segmentNames, categories, nextPosition, onClose, onDone }: {
  storeId: string; segmentNames: string[]; categories: MiniCategory[]; nextPosition: number;
  onClose: () => void; onDone: (msg: string, pizzaCategoryId: string | null) => void;
}) {
  const db = getSupabase();
  const matched = useMemo(() => kitsForSegments(segmentNames), [segmentNames]);
  const [kit, setKit] = useState<MenuKit>(matched[0] ?? MENU_KITS[0]!);
  const [existingSets, setExistingSets] = useState<string[]>([]);
  const [cats, setCats] = useState<string[]>([]);
  const [sets, setSets] = useState<string[]>([]);
  const [pizza, setPizza] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { loadOptionSets(storeId).then((s) => setExistingSets(s.map((x) => x.name))); }, [storeId]);
  const plan = useMemo(() => kitPlan(kit, categories.map((c) => c.name), existingSets), [kit, categories, existingSets]);
  // Trocou o ramo (ou chegaram os complementos que a loja já tem): marca tudo do modelo de novo
  const [planFor, setPlanFor] = useState<typeof plan | null>(null);
  if (planFor !== plan) {
    setPlanFor(plan);
    setCats(plan.categories);
    setSets(plan.sets.map((s) => s.name));
  }

  async function apply() {
    setBusy(true);
    setError(null);
    try {
      let pos = nextPosition;
      const made: { id: string; name: string }[] = [];
      if (cats.length) {
        const { data, error: e } = await db.from("menu_categories").insert(cats.map((name) => ({ store_id: storeId, name, position: pos++ }))).select("id, name");
        if (e) throw e;
        made.push(...(data ?? []));
      }
      for (const d of plan.sets.filter((s) => sets.includes(s.name))) {
        const { error: e } = await saveSet(storeId, fromDraft(d));
        if (e) throw e;
      }
      let pizzaCat: string | null = null;
      if (kit.pizza && pizza) {
        const all = [...categories, ...made];
        pizzaCat = all.find((c) => /pizza/i.test(c.name) && !/doce/i.test(c.name))?.id ?? null;
        if (!pizzaCat) {
          const { data, error: e } = await db.from("menu_categories").insert({ store_id: storeId, name: "Pizzas", position: pos++ }).select("id").single();
          if (e) throw e;
          pizzaCat = data.id;
        }
      }
      onDone(`Pronto: ${plural(cats.length, "categoria criada", "categorias criadas")} e ${plural(sets.length, "complemento pronto", "complementos prontos")}. Agora coloque os preços${kit.pizza && pizza ? " e monte as pizzas" : ""}.`, pizzaCat);
    } catch (e) {
      setError(dbMessage(e as { message: string }, "Não foi possível criar. Confira a internet e tente de novo."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer onClose={onClose}>
      <div className="row">
        <h2 className="h1" style={{ fontSize: 22 }}>Modelo do seu ramo</h2>
        <button className="btn sm" onClick={onClose}>Fechar</button>
      </div>
      <p className="muted" style={{ margin: 0 }}>Comece o cardápio com as categorias e os complementos que lojas do seu ramo usam. Marque só o que serve para você. Nada tem preço: você coloca os seus.</p>
      <div className="row-left" style={{ flexWrap: "wrap" }} data-testid="kit-choices">
        {matched.map((k) => <button key={k.key} className={`chip${k.key === kit.key ? " on" : ""}`} onClick={() => setKit(k)}>{k.name}</button>)}
        <select className="input" style={{ width: 220 }} value={matched.includes(kit) ? "" : kit.key} aria-label="Outro ramo"
                onChange={(e) => { const k = MENU_KITS.find((x) => x.key === e.target.value); if (k) setKit(k); }}>
          <option value="">{matched.length ? "Outro ramo…" : "Escolha o ramo…"}</option>
          {MENU_KITS.filter((k) => !matched.includes(k)).map((k) => <option key={k.key} value={k.key}>{k.name}</option>)}
        </select>
      </div>
      <div className="tip"><strong>{kit.name}</strong><span>{kit.tip}</span></div>

      <div className="group-box">
        <strong>Categorias</strong>
        {plan.categories.length === 0 && <span className="muted small-up">Você já tem todas as categorias deste modelo.</span>}
        {plan.categories.map((name) => (
          <label key={name} className="check"><input type="checkbox" checked={cats.includes(name)} onChange={(e) => setCats(e.target.checked ? [...cats, name] : cats.filter((x) => x !== name))} />{name}</label>
        ))}
      </div>
      <div className="group-box">
        <strong>Complementos prontos</strong>
        {plan.sets.length === 0 && <span className="muted small-up">Você já tem todos os complementos deste modelo.</span>}
        {plan.sets.map((d) => (
          <label key={d.name} className="check" style={{ alignItems: "flex-start" }}>
            <input type="checkbox" checked={sets.includes(d.name)} onChange={(e) => setSets(e.target.checked ? [...sets, d.name] : sets.filter((x) => x !== d.name))} />
            <span><strong>{d.name}</strong> <span className="muted small-up">· {describeGroupRule({ min: d.min, max: d.max, required: d.min > 0 })}</span><br />
              <span className="muted small-up">{d.items.map((i) => i.name).join(", ")}</span></span>
          </label>
        ))}
      </div>
      {kit.pizza && (
        <label className="check"><input type="checkbox" checked={pizza} onChange={(e) => setPizza(e.target.checked)} />Abrir o assistente de pizzas depois (tamanhos, sabores, massas e bordas)</label>
      )}
      {error && <p className="error">{error}</p>}
      <div className="row">
        <span />
        <button className="btn primary" disabled={busy || (cats.length === 0 && sets.length === 0 && !(kit.pizza && pizza))} onClick={apply}>{busy ? "Criando…" : "Criar no meu cardápio"}</button>
      </div>
    </Drawer>
  );
}

// ---------------------------------------------------------------------------
// Peça também
// ---------------------------------------------------------------------------
/** Escolhe até 6 produtos da loja para sugerir ao cliente junto deste. */
export function SuggestionsPicker({ products, value, excludeId, onChange, hint }: {
  products: { id: string; name: string; price_cents: number }[]; value: string[]; excludeId?: string;
  onChange: (ids: string[]) => void; hint: string;
}) {
  const byId = new Map(products.map((p) => [p.id, p]));
  return (
    <div className="group-box" data-testid="suggestions-picker">
      <strong>Peça também</strong>
      <span className="muted small-up">{hint}</span>
      <div className="row-left" style={{ flexWrap: "wrap" }}>
        {value.map((id) => (
          <span key={id} className="chip on" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
            {byId.get(id)?.name ?? "Produto"}
            <button aria-label={`Tirar ${byId.get(id)?.name ?? "produto"} das sugestões`} onClick={() => onChange(value.filter((x) => x !== id))}
                    style={{ border: 0, background: "none", color: "inherit", cursor: "pointer", font: "inherit", padding: 0 }}>×</button>
          </span>
        ))}
      </div>
      {value.length < 6 && (
        <select className="input" value="" aria-label="Sugerir um produto" onChange={(e) => e.target.value && onChange([...value, e.target.value])}>
          <option value="">+ Sugerir um produto</option>
          {products.filter((p) => p.id !== excludeId && !value.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name} · {formatBRL(p.price_cents)}</option>)}
        </select>
      )}
    </div>
  );
}
