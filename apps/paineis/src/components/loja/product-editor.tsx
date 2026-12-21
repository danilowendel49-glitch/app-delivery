"use client";

import {
  PRODUCT_SEGMENTS, PRODUCT_TEMPLATES, SALE_UNITS, SALE_UNIT_LABEL, describeGroupRule, formatBRL, productMissingFields, saleUnitSuffix,
  type OptionPricing, type SaleUnit,
} from "@app/shared";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { MoneyInput } from "./money-input";
import { uploadMenuPhoto } from "./photo";

export type Category = { id: string; name: string };

type Option = { id: string; name: string; price_cents: number; active: boolean; isNew?: boolean };
type Group = {
  id: string; name: string; min_choices: number; max_choices: number; required: boolean; pricing: OptionPricing;
  options: Option[]; isNew?: boolean;
};
type Product = {
  id: string; name: string; description: string; price_cents: number | null; original_price_cents: number | null;
  category_id: string | null; photo_url: string | null; active: boolean; stock: number | null; is_drink: boolean; unit: string;
  barcode: string | null; adults_only: boolean;
};
type Component = { component_id: string; quantity: number };
type Pick = { id: string; name: string; price_cents: number };

const PRICING_TEXT: Record<OptionPricing, string> = {
  soma: "Soma o preço de cada opção (adicionais)",
  maior: "Vale a opção mais cara (pizza meio a meio pelo maior)",
  media: "Vale a média das opções (pizza meio a meio pela média)",
};

const newGroup = (): Group => ({
  id: crypto.randomUUID(), name: "", min_choices: 0, max_choices: 1, required: false, pricing: "soma", options: [], isNew: true,
});
/** Atalho: tamanhos P, M e G, cada um com o seu preço (o cliente escolhe um). */
const sizeGroup = (): Group => ({
  id: crypto.randomUUID(), name: "Tamanho", min_choices: 1, max_choices: 1, required: true, pricing: "soma", isNew: true,
  options: ["P", "M", "G"].map((name) => ({ id: crypto.randomUUID(), name, price_cents: 0, active: true, isNew: true })),
});
const newOption = (): Option => ({ id: crypto.randomUUID(), name: "", price_cents: 0, active: true, isNew: true });

/** Painel lateral para criar ou editar um produto com fotos e complementos. */
export function ProductEditor({ storeId, productId, categories, defaultCategoryId, onClose, onSaved }: {
  storeId: string; productId: string | null; categories: Category[]; defaultCategoryId: string | null;
  onClose: () => void; onSaved: () => void;
}) {
  const db = getSupabase();
  const [product, setProduct] = useState<Product | null>(() =>
    productId ? null : {
      id: crypto.randomUUID(), name: "", description: "", price_cents: null, original_price_cents: null,
      category_id: defaultCategoryId, photo_url: null, active: true, stock: null, is_drink: false, unit: "unidade",
      barcode: null, adults_only: false,
    });
  const [components, setComponents] = useState<Component[]>([]);
  const [others, setOthers] = useState<Pick[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [removedGroups, setRemovedGroups] = useState<string[]>([]);
  const [removedOptions, setRemovedOptions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Produtos da loja que podem entrar num combo (quem já é combo não entra em outro)
  useEffect(() => {
    db.from("products").select("id, name, price_cents, product_components!product_components_product_id_fkey(component_id)").eq("store_id", storeId).order("name")
      .then(({ data }) => setOthers((data ?? []).filter((x) => x.product_components.length === 0).map(({ id, name, price_cents }) => ({ id, name, price_cents }))));
  }, [db, storeId]);

  useEffect(() => {
    if (!productId) return;
    db.from("products")
      .select("id, name, description, price_cents, original_price_cents, category_id, photo_url, active, stock, is_drink, unit, barcode, adults_only, product_components!product_components_product_id_fkey(component_id, quantity, position), option_groups(id, name, min_choices, max_choices, required, pricing, position, options(id, name, price_cents, active, position))")
      .eq("id", productId).single()
      .then(({ data }) => {
        if (!data) return setError("Produto não encontrado.");
        const { option_groups, product_components, ...p } = data;
        setProduct({ ...p, description: p.description ?? "" });
        setComponents([...product_components].sort((a, b) => a.position - b.position).map(({ component_id, quantity }) => ({ component_id, quantity })));
        setGroups(
          [...option_groups].sort((a, b) => a.position - b.position).map(({ options, ...g }) => ({
            ...g, options: [...options].sort((a, b) => a.position - b.position),
          })),
        );
      });
  }, [db, productId]);

  if (!product) return <Drawer onClose={onClose}><p className="muted">{error ?? "Carregando…"}</p></Drawer>;

  const set = (patch: Partial<Product>) => setProduct({ ...product, ...patch });
  const setGroup = (i: number, patch: Partial<Group>) => setGroups(groups.map((g, j) => (j === i ? { ...g, ...patch } : g)));
  const setOption = (gi: number, oi: number, patch: Partial<Option>) =>
    setGroup(gi, { options: groups[gi]!.options.map((o, j) => (j === oi ? { ...o, ...patch } : o)) });

  const pickOf = (id: string) => others.find((x) => x.id === id);
  const comboSum = components.reduce((n, c) => n + (pickOf(c.component_id)?.price_cents ?? 0) * c.quantity, 0);

  const missing = productMissingFields({
    name: product.name, priceCents: product.price_cents,
    groups: groups.map((g) => ({ name: g.name, min: g.min_choices, max: g.max_choices, required: g.required, options: g.options })),
  });

  // Modelo do segmento: preenche a unidade e os blocos de escolha. A loja ajusta tudo antes de publicar.
  function applyTemplate(key: string) {
    const t = PRODUCT_TEMPLATES.find((x) => x.key === key);
    if (!t) return;
    if (groups.length > 0 && !window.confirm("Trocar os blocos de escolha pelos do modelo?")) return;
    setRemovedGroups([...removedGroups, ...groups.filter((g) => !g.isNew).map((g) => g.id)]);
    set({ unit: t.unit, is_drink: !!t.isDrink });
    setGroups(t.groups.map((g) => ({
      id: crypto.randomUUID(), name: g.name, min_choices: g.min, max_choices: g.max, required: g.required, pricing: g.pricing, isNew: true,
      options: g.options.map((name) => ({ id: crypto.randomUUID(), name, price_cents: 0, active: true, isNew: true })),
    })));
  }

  function validate(): string | null {
    if (!product!.name.trim()) return "Dê um nome ao produto.";
    if (product!.price_cents == null) return "Informe o preço.";
    if (product!.barcode && !/^\d{8,14}$/.test(product!.barcode)) return "O código de barras tem de 8 a 14 números.";
    for (const g of groups) {
      if (!g.name.trim()) return "Todo grupo de complementos precisa de um nome.";
      const min = g.required ? Math.max(1, g.min_choices) : g.min_choices;
      if (g.max_choices < 1 || g.max_choices < min) return `Em "${g.name}", o máximo precisa ser maior ou igual ao mínimo.`;
      if (g.options.length === 0) return `Adicione pelo menos uma opção em "${g.name}".`;
      if (g.options.some((o) => !o.name.trim())) return `Toda opção de "${g.name}" precisa de um nome.`;
    }
    return null;
  }

  async function save() {
    const problem = validate();
    if (problem) return setError(problem);
    setError(null);
    setBusy(true);
    try {
      const p = product!;
      const { error: e1 } = await db.from("products").upsert({
        id: p.id, store_id: storeId, name: p.name.trim(), description: p.description.trim() || null,
        price_cents: p.price_cents!, original_price_cents: p.original_price_cents, category_id: p.category_id,
        photo_url: p.photo_url, active: p.active, stock: p.stock, is_drink: p.is_drink, unit: p.unit,
        barcode: p.barcode || null, adults_only: p.adults_only,
      });
      if (e1) throw e1;
      // Combo: grava a lista do jeito que está na tela
      const keep = components.map((c) => c.component_id);
      const gone = db.from("product_components").delete().eq("product_id", p.id);
      const { error: ec1 } = await (keep.length ? gone.not("component_id", "in", `(${keep.join(",")})`) : gone);
      if (ec1) throw ec1;
      if (components.length) {
        const { error: ec2 } = await db.from("product_components").upsert(components.map((c, i) => ({ product_id: p.id, component_id: c.component_id, quantity: c.quantity, position: i })));
        if (ec2) throw new Error(ec2.message);
      }
      if (removedOptions.length) {
        const { error } = await db.from("options").delete().in("id", removedOptions);
        if (error) throw error;
      }
      if (removedGroups.length) {
        const { error } = await db.from("option_groups").delete().in("id", removedGroups);
        if (error) throw error;
      }
      if (groups.length) {
        const { error: e2 } = await db.from("option_groups").upsert(groups.map((g, i) => ({
          id: g.id, product_id: p.id, name: g.name.trim(), required: g.required, pricing: g.pricing, position: i,
          min_choices: g.required ? Math.max(1, g.min_choices) : g.min_choices, max_choices: g.max_choices,
        })));
        if (e2) throw e2;
        const options = groups.flatMap((g) => g.options.map((o, i) => ({
          id: o.id, group_id: g.id, name: o.name.trim(), price_cents: o.price_cents, active: o.active, position: i,
        })));
        if (options.length) {
          const { error: e3 } = await db.from("options").upsert(options);
          if (e3) throw e3;
        }
      }
      onSaved();
    } catch (e) {
      // As regras do combo vêm do banco já em português
      setError(e instanceof Error && /combo/i.test(e.message) ? e.message : "Não foi possível salvar. Confira a internet e tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!productId || !window.confirm(`Apagar "${product!.name}"? Pedidos antigos continuam com o nome e o preço da época.`)) return;
    setBusy(true);
    const { error: e } = await db.from("products").delete().eq("id", productId);
    setBusy(false);
    if (e) return setError("Não foi possível apagar. Você pode desligar o produto em vez de apagar.");
    onSaved();
  }

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    setPhotoBusy(true);
    setError(null);
    try {
      set({ photo_url: await uploadMenuPhoto(storeId, file) });
    } catch {
      setError("Não foi possível enviar a foto. Use JPG ou PNG de até 2 MB.");
    } finally {
      setPhotoBusy(false);
    }
  }

  return (
    <Drawer onClose={onClose}>
      <div className="row">
        <h2 className="h1" style={{ fontSize: 22 }}>{productId ? "Editar produto" : "Novo produto"}</h2>
        <button className="btn sm" onClick={onClose}>Fechar</button>
      </div>

      {!productId ? (
        <label className="field">Começar por um modelo do segmento
          <select value="" onChange={(e) => applyTemplate(e.target.value)} aria-label="Modelo do segmento">
            <option value="">Do zero (sem modelo)</option>
            {PRODUCT_SEGMENTS.map((seg) => (
              <optgroup key={seg} label={seg}>
                {PRODUCT_TEMPLATES.filter((t) => t.segment === seg).map((t) => <option key={t.key} value={t.key}>{t.name} · {t.hint}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
      ) : null}

      <div className="photo-box">
        <div className="thumb">{product.photo_url ? <img src={product.photo_url} alt="" /> : "Sem foto"}</div>
        <label className="btn" style={{ display: "inline-flex", alignItems: "center" }}>
          {photoBusy ? "Enviando…" : product.photo_url ? "Trocar foto" : "Adicionar foto"}
          <input type="file" accept="image/*" hidden onChange={(e) => pickPhoto(e.target.files?.[0])} />
        </label>
        {product.photo_url && <button className="btn sm" onClick={() => set({ photo_url: null })}>Tirar foto</button>}
      </div>

      <label className="field">Nome
        <input value={product.name} onChange={(e) => set({ name: e.target.value })} placeholder="Ex.: Combo clássico" />
      </label>
      <label className="field">Descrição
        <textarea rows={2} value={product.description} onChange={(e) => set({ description: e.target.value })}
                  placeholder="Ex.: Smash de 90 g, batata média e refrigerante lata" />
      </label>
      <div className="fields-2">
        <label className="field">Preço (R$)
          <MoneyInput value={product.price_cents} onChange={(v) => set({ price_cents: v })} />
        </label>
        <label className="field">Preço antigo, riscado (opcional)
          <MoneyInput value={product.original_price_cents} onChange={(v) => set({ original_price_cents: v })} placeholder="" />
        </label>
      </div>
      <div className="fields-2">
        <label className="field">Categoria
          <select value={product.category_id ?? ""} onChange={(e) => set({ category_id: e.target.value || null })}>
            <option value="">Sem categoria</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="field">Estoque (vazio = sem controle)
          <input inputMode="numeric" value={product.stock ?? ""}
                 onChange={(e) => set({ stock: e.target.value === "" ? null : Math.max(0, Number(e.target.value.replace(/\D/g, ""))) })} />
        </label>
      </div>
      <label className="field">Unidade de venda
        <select value={product.unit} onChange={(e) => set({ unit: e.target.value })} aria-label="Unidade de venda">
          {SALE_UNITS.map((u: SaleUnit) => <option key={u} value={u}>{SALE_UNIT_LABEL[u]}</option>)}
        </select>
      </label>
      <label className="check">
        <input type="checkbox" checked={product.active} onChange={(e) => set({ active: e.target.checked })} />
        Mostrar no app
      </label>
      <label className="check" title="O pedido ganha o selo Bebida para o entregador levar separado">
        <input type="checkbox" checked={product.is_drink} onChange={(e) => set({ is_drink: e.target.checked })} />
        É bebida (o pedido mostra o selo &quot;Bebida&quot; para o entregador)
      </label>

      <label className="check" title="O cliente confirma que tem 18 anos ou mais antes de colocar na sacola">
        <input type="checkbox" checked={product.adults_only} onChange={(e) => set({ adults_only: e.target.checked })} />
        Só para maiores de 18 (bebida alcoólica): o cliente confirma a idade antes de adicionar
      </label>
      <label className="field">Código de barras (opcional)
        <input inputMode="numeric" value={product.barcode ?? ""} placeholder="Ex.: 7891234567895"
               onChange={(e) => set({ barcode: e.target.value.replace(/\D/g, "").slice(0, 14) || null })} />
      </label>

      <div className="row">
        <h3 style={{ margin: 0 }}>Combo</h3>
      </div>
      <p className="muted small-up" style={{ margin: 0 }}>
        Para vender vários produtos juntos por um preço só, escolha aqui o que o combo inclui. O preço do combo é o preço deste produto.
      </p>
      {components.map((c, i) => (
        <div key={c.component_id} className="row-left">
          <input className="input" style={{ width: 72 }} inputMode="numeric" aria-label="Quantidade no combo" value={c.quantity}
                 onChange={(e) => setComponents(components.map((x, j) => (j === i ? { ...x, quantity: Math.min(20, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1)) } : x)))} />
          <span style={{ flex: 1 }}>{pickOf(c.component_id)?.name ?? "Produto"}</span>
          <button className="btn sm" aria-label="Tirar do combo" onClick={() => setComponents(components.filter((_, j) => j !== i))}>Tirar</button>
        </div>
      ))}
      <select className="input" value="" aria-label="Adicionar produto ao combo"
              onChange={(e) => e.target.value && setComponents([...components, { component_id: e.target.value, quantity: 1 }])}>
        <option value="">+ Adicionar produto ao combo</option>
        {others.filter((x) => x.id !== product.id && !components.some((c) => c.component_id === x.id)).map((x) => (
          <option key={x.id} value={x.id}>{x.name} · {formatBRL(x.price_cents)}</option>
        ))}
      </select>
      {components.length > 0 && product.price_cents != null ? (
        <p className="muted small-up" style={{ margin: 0 }}>
          Separados, esses produtos somam {formatBRL(comboSum)}.{" "}
          {comboSum > product.price_cents ? `No combo o cliente economiza ${formatBRL(comboSum - product.price_cents)}.` : "O combo não está mais barato que comprar separado."}
        </p>
      ) : null}

      <div className="row">
        <h3 style={{ margin: 0 }}>Blocos de escolha</h3>
        <div className="row-left">
          <button className="btn sm" title="Tamanhos com preços diferentes, como P, M e G" onClick={() => setGroups([...groups, sizeGroup()])}>+ Tamanhos</button>
          <button className="btn sm" onClick={() => setGroups([...groups, newGroup()])}>+ Bloco de escolha</button>
        </div>
      </div>
      {groups.length === 0 && <p className="muted" style={{ margin: 0 }}>Ex.: &quot;Escolha a bebida&quot;, &quot;Adicionais&quot;, &quot;Sabores da pizza&quot;.</p>}
      {groups.map((g, gi) => (
        <div key={g.id} className="group-box">
          <div className="row">
            <input className="field" style={{ flex: 1, font: "inherit", fontWeight: 700, padding: "8px 10px", border: "1px solid #dcdce1", borderRadius: 8 }}
                   value={g.name} placeholder="Nome do grupo" onChange={(e) => setGroup(gi, { name: e.target.value })} />
            <button className="btn sm" disabled={gi === 0} onClick={() => setGroups(swap(groups, gi, gi - 1))} aria-label="Subir">↑</button>
            <button className="btn sm" disabled={gi === groups.length - 1} onClick={() => setGroups(swap(groups, gi, gi + 1))} aria-label="Descer">↓</button>
            <button className="btn sm danger" onClick={() => {
              if (!g.isNew) setRemovedGroups([...removedGroups, g.id]);
              setGroups(groups.filter((_, j) => j !== gi));
            }}>Remover</button>
          </div>
          <div className="fields-3">
            <label className="field">Mínimo
              <input inputMode="numeric" value={g.min_choices}
                     onChange={(e) => setGroup(gi, { min_choices: Number(e.target.value.replace(/\D/g, "") || 0) })} />
            </label>
            <label className="field">Máximo
              <input inputMode="numeric" value={g.max_choices}
                     onChange={(e) => setGroup(gi, { max_choices: Number(e.target.value.replace(/\D/g, "") || 0) })} />
            </label>
            <label className="check" style={{ alignSelf: "end", paddingBottom: 10 }}>
              <input type="checkbox" checked={g.required} onChange={(e) => setGroup(gi, { required: e.target.checked })} />
              Obrigatório
            </label>
          </div>
          <label className="field">Preço das opções
            <select value={g.pricing} onChange={(e) => setGroup(gi, { pricing: e.target.value as OptionPricing })}>
              {(Object.keys(PRICING_TEXT) as OptionPricing[]).map((k) => <option key={k} value={k}>{PRICING_TEXT[k]}</option>)}
            </select>
          </label>
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>
            O cliente vê: {describeGroupRule({ min: g.min_choices, max: g.max_choices, required: g.required })}
          </p>
          {g.options.map((o, oi) => (
            <div key={o.id} className="option-row">
              <input value={o.name} placeholder="Opção" onChange={(e) => setOption(gi, oi, { name: e.target.value })} />
              <MoneyInput value={o.price_cents} onChange={(v) => setOption(gi, oi, { price_cents: v ?? 0 })} />
              <label className="check" title="Disponível">
                <input type="checkbox" checked={o.active} onChange={(e) => setOption(gi, oi, { active: e.target.checked })} />
              </label>
              <button className="btn sm danger" aria-label="Remover opção" onClick={() => {
                if (!o.isNew) setRemovedOptions([...removedOptions, o.id]);
                setGroup(gi, { options: g.options.filter((_, j) => j !== oi) });
              }}>×</button>
            </div>
          ))}
          <button className="btn sm" onClick={() => setGroup(gi, { options: [...g.options, newOption()] })}>+ Opção</button>
          {g.options.some((o) => o.price_cents > 0) && (
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>
              Opções de {formatBRL(Math.min(...g.options.map((o) => o.price_cents)))} a {formatBRL(Math.max(...g.options.map((o) => o.price_cents)))}
            </p>
          )}
        </div>
      ))}

      <div className="group-box" data-testid="product-preview">
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>Como o cliente vai ver</p>
        <div className="photo-box">
          <div className="thumb">{product.photo_url ? <img src={product.photo_url} alt="" /> : "Sem foto"}</div>
          <div>
            <strong>{product.name.trim() || "Nome do produto"}</strong>
            {product.description.trim() ? <div className="muted small-up">{product.description.trim()}</div> : null}
            <div><strong>{product.price_cents != null ? `${formatBRL(product.price_cents)}${saleUnitSuffix(product.unit)}` : "Sem preço"}</strong></div>
          </div>
        </div>
        {!product.photo_url ? <p className="muted" style={{ margin: 0, fontSize: 12 }}>Produto com foto vende mais. Envie uma foto quando puder.</p> : null}
        {groups.map((g) => (
          <div key={g.id} className="small-up">
            <strong>{g.name.trim() || "Bloco sem nome"}</strong> · {describeGroupRule({ min: g.min_choices, max: g.max_choices, required: g.required })}
            <div className="muted">{g.options.filter((o) => o.active).map((o) => `${o.name || "opção"}${o.price_cents > 0 ? ` (+ ${formatBRL(o.price_cents)})` : ""}`).join(" · ") || "sem opções"}</div>
          </div>
        ))}
      </div>

      {missing.length > 0 ? <p className="muted" style={{ margin: 0 }}>Para publicar, falta: {missing.join("; ")}.</p> : null}
      {error && <p className="error">{error}</p>}
      <div className="row">
        {productId ? <button className="btn danger" onClick={remove} disabled={busy}>Apagar produto</button> : <span />}
        <button className="btn primary" onClick={save} disabled={busy || photoBusy || missing.length > 0}>{busy ? "Salvando…" : productId ? "Salvar produto" : "Publicar produto"}</button>
      </div>
    </Drawer>
  );
}

function swap<T>(list: T[], a: number, b: number): T[] {
  const copy = [...list];
  [copy[a], copy[b]] = [copy[b]!, copy[a]!];
  return copy;
}

export function Drawer({ children, onClose, wide }: { children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <div className="drawer-bg" onClick={onClose}>
      <div className={`drawer${wide ? " wide" : ""}`} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>
  );
}
