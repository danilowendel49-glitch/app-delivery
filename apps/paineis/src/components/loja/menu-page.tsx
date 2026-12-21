"use client";

import { endOfTodayISO, isProductSoldOut, formatBRL, startingPriceCents, type OptionPricing, plural } from "@app/shared";
import { useCallback, useEffect, useState } from "react";
import { MenuImport } from "@/components/loja/menu-import";
import { Drawer, ProductEditor } from "@/components/loja/product-editor";
import { useStore } from "@/components/loja/store-context";
import { getSupabase } from "@/lib/supabase";

type Category = { id: string; name: string; position: number; active: boolean; available_from: string | null; available_to: string | null };
type Product = {
  id: string; name: string; description: string | null; price_cents: number; photo_url: string | null; active: boolean;
  category_id: string | null; sold_out_until: string | null; stock: number | null; position: number;
  barcode: string | null; adults_only: boolean; product_components: { component_id: string }[];
  option_groups: { id: string; required: boolean; min_choices: number; max_choices: number; pricing: OptionPricing; options: { id: string; price_cents: number; active: boolean }[] }[];
};

function priceLabel(p: Product) {
  const from = startingPriceCents({
    priceCents: p.price_cents,
    groups: p.option_groups.map((g) => ({
      id: g.id, name: "", min: g.min_choices, max: g.max_choices, required: g.required, pricing: g.pricing,
      options: g.options.map((o) => ({ id: o.id, name: "", priceCents: o.price_cents, active: o.active })),
    })),
  });
  const hasExtras = p.option_groups.some((g) => g.options.some((o) => o.price_cents > 0));
  return hasExtras && from !== p.price_cents ? `a partir de ${formatBRL(from)}` : formatBRL(from);
}

const isSoldOut = (p: Product) => isProductSoldOut(p);

export function MenuPage() {
  const { store } = useStore();
  const db = getSupabase();
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [selected, setSelected] = useState<string | "none" | null>(null);
  const [editing, setEditing] = useState<{ id: string | null } | null>(null);
  const [editingCategory, setEditingCategory] = useState<Category | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const [version, setVersion] = useState(0);
  /** Recarrega o cardápio do banco. */
  const load = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let active = true;
    Promise.all([
      db.from("menu_categories").select("id, name, position, active, available_from, available_to").eq("store_id", store.id).order("position"),
      db.from("products").select("id, name, description, price_cents, photo_url, active, category_id, sold_out_until, stock, position, barcode, adults_only, product_components!product_components_product_id_fkey(component_id), option_groups(id, required, min_choices, max_choices, pricing, options(id, price_cents, active))")
        .eq("store_id", store.id).order("position").order("name"),
    ]).then(([c, p]) => {
      if (!active) return;
      setCategories(c.data ?? []);
      setProducts(p.data ?? []);
      setSelected((cur) => (cur === "none" || (cur && c.data?.some((x) => x.id === cur)) ? cur : (c.data?.[0]?.id ?? "none")));
    });
    return () => {
      active = false;
    };
  }, [db, store.id, version]);

  if (!categories) return <p className="muted">Carregando cardápio…</p>;

  // Busca por nome ou código de barras olha o cardápio inteiro, não só a categoria aberta
  const q = query.trim().toLowerCase();
  const inCategory = q
    ? products.filter((p) => p.name.toLowerCase().includes(q) || (p.barcode ?? "").includes(q))
    : products.filter((p) => (selected === "none" ? p.category_id == null : p.category_id === selected));
  const noPhoto = products.filter((p) => p.active && !p.photo_url).length;
  const uncategorized = products.filter((p) => p.category_id == null).length;

  async function toggleSoldOut(p: Product) {
    setError(null);
    const soldOut = isSoldOut(p);
    const patch = soldOut ? { sold_out_until: null, ...(p.stock === 0 ? { stock: null } : {}) } : { sold_out_until: endOfTodayISO() };
    setProducts(products.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
    const { error: e } = await db.from("products").update(patch).eq("id", p.id);
    if (e) {
      setError("Não foi possível mudar. Confira a internet.");
      load();
    }
  }

  async function moveCategory(index: number, dir: -1 | 1) {
    const list = [...categories!];
    const other = index + dir;
    if (other < 0 || other >= list.length) return;
    [list[index], list[other]] = [list[other]!, list[index]!];
    setCategories(list);
    await Promise.all(list.map((c, i) => db.from("menu_categories").update({ position: i }).eq("id", c.id)));
  }

  return (
    <>
      <div className="row">
        <h1 className="h1">Cardápio</h1>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" onClick={() => setImporting(true)} title="A inteligência artificial lê a foto, o PDF, o texto ou o link do cardápio e você só revisa">Cadastrar com IA</button>
          <button className="btn primary" onClick={() => setEditing({ id: null })}>+ Novo produto</button>
        </div>
      </div>

      {noPhoto > 0 && (
        <div className="tip">
          <strong>{noPhoto === 1 ? "1 produto sem foto vende menos" : `${noPhoto} produtos sem foto vendem menos`}</strong>
          <span>Abra o produto e toque em &quot;Adicionar foto&quot;. A foto é diminuída sozinha para carregar rápido no celular.</span>
        </div>
      )}
      {error && <p className="error">{error}</p>}

      <div className="menu-cols">
        <nav className="cat-nav" aria-label="Categorias">
          {categories.map((c, i) => (
            <div key={c.id} style={{ display: "flex", alignItems: "center", flexWrap: "wrap" }}>
              <button className={`cat-item${selected === c.id ? " active" : ""}`} style={{ flex: 1, opacity: c.active ? 1 : 0.5 }}
                      onClick={() => setSelected(c.id)} onDoubleClick={() => setEditingCategory(c)}>
                {c.name}<span className="count">{products.filter((p) => p.category_id === c.id).length}</span>
              </button>
              {selected === c.id && (
                <div style={{ display: "flex", gap: 6, width: "100%", padding: "2px 6px 8px" }}>
                  <button className="btn sm" aria-label="Subir categoria" title="Subir na ordem do cardápio" disabled={i === 0} onClick={() => moveCategory(i, -1)}>↑</button>
                  <button className="btn sm" aria-label="Descer categoria" title="Descer na ordem do cardápio" disabled={i === categories.length - 1} onClick={() => moveCategory(i, 1)}>↓</button>
                  <button className="btn sm" aria-label="Editar categoria" title="Renomear ou esconder" onClick={() => setEditingCategory(c)}>Editar</button>
                </div>
              )}
            </div>
          ))}
          {uncategorized > 0 && (
            <button className={`cat-item${selected === "none" ? " active" : ""}`} onClick={() => setSelected("none")}>
              Sem categoria<span className="count">{uncategorized}</span>
            </button>
          )}
          <button className="cat-item add" onClick={() => setEditingCategory("new")}>+ Nova categoria</button>
        </nav>

        <section className="products">
          <input className="input" style={{ width: "100%" }} type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                 placeholder="Buscar por nome ou código de barras" aria-label="Buscar produto por nome ou código de barras" />
          {inCategory.length === 0 && <p className="empty">{q ? "Nenhum produto com esse nome ou código." : <>Nenhum produto aqui ainda. Toque em &quot;+ Novo produto&quot;.</>}</p>}
          {inCategory.map((p) => {
            const off = isSoldOut(p);
            return (
              <div key={p.id} className={`product-row${off || !p.active ? " off" : ""}`}>
                <div className="thumb">{p.photo_url ? <img src={p.photo_url} alt="" /> : "Sem foto"}</div>
                <div className="product-main" onClick={() => setEditing({ id: p.id })} role="button" tabIndex={0}
                     onKeyDown={(e) => e.key === "Enter" && setEditing({ id: p.id })}>
                  <strong>{p.name}</strong>
                  <div>
                    {[p.description, p.option_groups.length ? `${plural(p.option_groups.length, "grupo", "grupos")} de complementos` : null,
                      p.product_components.length ? `combo com ${plural(p.product_components.length, "produto", "produtos")}` : null, p.adults_only ? "só para maiores de 18" : null,
                      p.barcode ? `cód. ${p.barcode}` : null,
                      p.stock != null ? `estoque ${p.stock}` : null, !p.active ? "escondido do app" : null]
                      .filter(Boolean).join(" · ")}
                  </div>
                </div>
                <div className="price">{priceLabel(p)}</div>
                <button className="toggle" onClick={() => toggleSoldOut(p)} aria-pressed={!off}
                        style={{ color: off ? "#5c5c66" : "#15803d" }}>
                  {off ? "Esgotado" : "Disponível"}
                  <span className={`track${off ? "" : " on"}`}><span className="knob" /></span>
                </button>
              </div>
            );
          })}
          <p className="muted" style={{ fontSize: 12, padding: "12px 0", margin: 0 }}>
            Produto esgotado some do app na hora e volta sozinho amanhã.
          </p>
        </section>
      </div>

      {editing && (
        <ProductEditor
          storeId={store.id}
          productId={editing.id}
          categories={categories}
          defaultCategoryId={selected && selected !== "none" ? selected : null}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
      {importing && (
        <MenuImport
          storeId={store.id}
          categories={categories}
          products={products.map((p) => ({ id: p.id, name: p.name, priceCents: p.price_cents }))}
          onClose={() => setImporting(false)}
          onSaved={() => { setImporting(false); load(); }}
        />
      )}
      {editingCategory && (
        <CategoryEditor
          storeId={store.id}
          category={editingCategory === "new" ? null : editingCategory}
          nextPosition={categories.length}
          productCount={editingCategory === "new" ? 0 : products.filter((p) => p.category_id === editingCategory.id).length}
          onClose={() => setEditingCategory(null)}
          onSaved={(id) => { setEditingCategory(null); if (id) setSelected(id); load(); }}
        />
      )}
    </>
  );
}

function CategoryEditor({ storeId, category, nextPosition, productCount, onClose, onSaved }: {
  storeId: string; category: Category | null; nextPosition: number; productCount: number;
  onClose: () => void; onSaved: (selectId: string | null) => void;
}) {
  const db = getSupabase();
  const [name, setName] = useState(category?.name ?? "");
  const [active, setActive] = useState(category?.active ?? true);
  const [limited, setLimited] = useState(Boolean(category?.available_from));
  const [from, setFrom] = useState(category?.available_from?.slice(0, 5) ?? "06:00");
  const [to, setTo] = useState(category?.available_to?.slice(0, 5) ?? "11:00");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!name.trim()) return setError("Dê um nome à categoria.");
    setBusy(true);
    const row = { name: name.trim(), active, available_from: limited ? from : null, available_to: limited ? to : null };
    const res = category
      ? await db.from("menu_categories").update(row).eq("id", category.id).select("id").single()
      : await db.from("menu_categories").insert({ ...row, store_id: storeId, position: nextPosition }).select("id").single();
    setBusy(false);
    if (res.error) return setError("Não foi possível salvar. Tente de novo.");
    onSaved(res.data.id);
  }

  async function remove() {
    if (!category) return;
    const msg = productCount > 0
      ? `Apagar "${category.name}"? Os ${productCount} produtos dela ficam em "Sem categoria".`
      : `Apagar "${category.name}"?`;
    if (!window.confirm(msg)) return;
    setBusy(true);
    const { error: e } = await db.from("menu_categories").delete().eq("id", category.id);
    setBusy(false);
    if (e) return setError("Não foi possível apagar.");
    onSaved(null);
  }

  return (
    <Drawer onClose={onClose}>
      <div className="row">
        <h2 className="h1" style={{ fontSize: 22 }}>{category ? "Editar categoria" : "Nova categoria"}</h2>
        <button className="btn sm" onClick={onClose}>Fechar</button>
      </div>
      <label className="field">Nome
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Hambúrgueres" autoFocus />
      </label>
      <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />Mostrar no app</label>
      <label className="check"><input type="checkbox" checked={limited} onChange={(e) => setLimited(e.target.checked)} />Só em alguns horários (ex.: café da manhã)</label>
      {limited && (
        <div className="fields-2">
          <label className="field">Das<input type="time" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="field">Até<input type="time" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <div className="row">
        {category ? <button className="btn danger" onClick={remove} disabled={busy}>Apagar categoria</button> : <span />}
        <button className="btn primary" onClick={save} disabled={busy}>{busy ? "Salvando…" : "Salvar"}</button>
      </div>
    </Drawer>
  );
}
