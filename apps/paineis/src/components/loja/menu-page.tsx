"use client";

import { RowMenu, Loading } from "@/components/ui";
import { endOfTodayISO, formatGrams, isProductSoldOut, formatBRL, percentPriceCents, saleUnitSuffix, startingPriceCents, stockAlerts, type OptionPricing, plural } from "@app/shared";
import { useCallback, useEffect, useState } from "react";
import { MenuImport } from "@/components/loja/menu-import";
import { KitDrawer, OptionSetsDrawer, PizzaWizard, SuggestionsPicker } from "@/components/loja/menu-easy";
import { MenuTurbo } from "@/components/loja/menu-turbo";
import { Drawer, ProductEditor } from "@/components/loja/product-editor";
import { SheetImport } from "@/components/loja/sheet-import";
import { useStore } from "@/components/loja/store-context";
import { getSupabase } from "@/lib/supabase";
import { askConfirm, notify } from "@/lib/ask";
import { Ico } from "@/components/viz";

type Category = { id: string; name: string; position: number; active: boolean; available_from: string | null; available_to: string | null; parent_id: string | null; platform_category_id: string | null; pizza_config: unknown; suggested_ids: string[] };
type PlatformCategory = { id: string; name: string };
type BulkChanges = { price_percent?: number; stock?: number; active?: boolean; category_id?: string };
type Product = {
  id: string; name: string; description: string | null; price_cents: number; photo_url: string | null; active: boolean;
  category_id: string | null; sold_out_until: string | null; stock: number | null; position: number;
  barcode: string | null; adults_only: boolean; product_components: { component_id: string }[];
  stock_min: number | null; expires_on: string | null; weight_step_grams: number | null; unit: string; pizza_size: string | null;
  option_groups: { id: string; set_id: string | null; required: boolean; min_choices: number; max_choices: number; pricing: OptionPricing; options: { id: string; name: string; price_cents: number; active: boolean; stock: number | null }[] }[];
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
  return hasExtras && from !== p.price_cents ? `a partir de ${formatBRL(from)}` : `${formatBRL(from)}${saleUnitSuffix(p.unit)}`;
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
  const [sheet, setSheet] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [suggested, setSuggested] = useState<PlatformCategory[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [turbo, setTurbo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [segmentNames, setSegmentNames] = useState<string[]>([]);
  const [setsOpen, setSetsOpen] = useState(false);
  const [kitOpen, setKitOpen] = useState(false);
  const [pizzaFor, setPizzaFor] = useState<Category | null>(null);

  const [version, setVersion] = useState(0);
  /** Recarrega o cardápio do banco. */
  const load = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let active = true;
    Promise.all([
      db.from("menu_categories").select("id, name, position, active, available_from, available_to, parent_id, platform_category_id, pizza_config, suggested_ids").eq("store_id", store.id).order("position"),
      db.from("products").select("id, name, description, price_cents, photo_url, active, category_id, sold_out_until, stock, position, barcode, adults_only, stock_min, expires_on, weight_step_grams, unit, pizza_size, product_components!product_components_product_id_fkey(component_id), option_groups(id, set_id, required, min_choices, max_choices, pricing, options(id, name, price_cents, active, stock))")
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

  // Categorias da plataforma para os segmentos desta loja: viram sugestão na hora de criar categoria
  useEffect(() => {
    let active = true;
    (async () => {
      const { data: st } = await db.from("stores").select("segment_id, extra_segment_ids").eq("id", store.id).single();
      const ids = [st?.segment_id, ...(st?.extra_segment_ids ?? [])].filter((x): x is string => Boolean(x));
      if (ids.length === 0) return;
      const { data: segs } = await db.from("segments").select("name").in("id", ids);
      const names = (segs ?? []).map((x) => x.name);
      if (active) setSegmentNames(names);
      if (names.length === 0) return;
      const { data } = await db.from("platform_categories").select("id, name").in("segment", names).eq("active", true).order("position");
      if (active) setSuggested(data ?? []);
    })();
    return () => {
      active = false;
    };
  }, [db, store.id]);

  if (!categories) return <Loading kind="table" label="Carregando cardápio…" />;

  // Ordem do menu: cada categoria principal seguida das subcategorias dela
  const tops = categories.filter((c) => !c.parent_id || !categories.some((x) => x.id === c.parent_id));
  const ordered = tops.flatMap((c) => [c, ...categories.filter((x) => x.parent_id === c.id)]);
  const alerts = stockAlerts(products.map((p) => ({
    name: p.name, stock: p.stock, stock_min: p.stock_min, expires_on: p.expires_on, weight_step_grams: p.weight_step_grams,
    options: p.option_groups.flatMap((g) => g.options.filter((o) => o.active).map((o) => ({ name: o.name, stock: o.stock }))),
  })));

  // Busca por nome ou código de barras olha o cardápio inteiro, não só a categoria aberta
  const q = query.trim().toLowerCase();
  const inCategory = q
    ? products.filter((p) => p.name.toLowerCase().includes(q) || (p.barcode ?? "").includes(q))
    : products.filter((p) => (selected === "none" ? p.category_id == null : p.category_id === selected));
  const selectedCategory = categories.find((c) => c.id === selected) ?? null;
  const miniProducts = products.map((p) => ({ id: p.id, name: p.name, price_cents: p.price_cents, category_id: p.category_id, active: p.active, option_groups: p.option_groups }));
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

  // Sobe ou desce entre as categorias do mesmo nível (principais entre si, subcategorias dentro da mesma principal)
  async function moveCategory(c: Category, dir: -1 | 1) {
    const siblings = c.parent_id && categories!.some((x) => x.id === c.parent_id) ? categories!.filter((x) => x.parent_id === c.parent_id) : tops;
    const index = siblings.findIndex((x) => x.id === c.id);
    const other = index + dir;
    if (other < 0 || other >= siblings.length) return;
    const moved = [...siblings];
    [moved[index], moved[other]] = [moved[other]!, moved[index]!];
    const isTop = siblings === tops;
    const list = isTop
      ? moved.flatMap((t) => [t, ...categories!.filter((x) => x.parent_id === t.id)])
      : tops.flatMap((t) => [t, ...(t.id === c.parent_id ? moved : categories!.filter((x) => x.parent_id === t.id))]);
    const next = list.map((x, i) => ({ ...x, position: i }));
    setCategories(next);
    await Promise.all(next.map((x) => db.from("menu_categories").update({ position: x.position }).eq("id", x.id)));
  }

  async function bulk(changes: BulkChanges, done: string) {
    setError(null);
    setNotice(null);
    const { data, error: e } = await db.rpc("store_bulk_edit_products", { store_id: store.id, product_ids: picked, changes });
    if (e) return setError(/[çãéí]| /.test(e.message) && e.message.length < 140 ? e.message : "Não foi possível mudar. Confira a internet.");
    setNotice(`${plural(Number(data ?? 0), "produto", "produtos")}: ${done}`);
    setPicked([]);
    load();
  }

  return (
    <>
      <div className="row">
        <h1 className="h1">Cardápio</h1>
        <div className="row gap-8">
          <RowMenu label="Ferramentas do cardápio" text="Ferramentas" items={[
            { label: "Modelo do ramo", onClick: () => setKitOpen(true) },
            { label: "Complementos prontos", onClick: () => setSetsOpen(true) },
            { label: "Importar planilha", onClick: () => setSheet(true) },
            { label: "Turbinar (preços e descrições)", onClick: () => setTurbo(true) },
          ]} />
          <button className="btn" onClick={() => window.open(`${process.env.NEXT_PUBLIC_CLIENT_URL || `${window.location.origin}/app`}/loja/${store.id}`, "_blank", "noopener")}
            title="Abre a loja no app do cliente, do jeito que o cliente vê (o que está escondido ou pausado não aparece)">Ver como o cliente vê</button>
          <button className="btn" onClick={() => setImporting(true)} title="A inteligência artificial lê a foto, o PDF, o texto ou o link do cardápio e você só revisa">{products.length ? "Atualizar com IA" : "Cadastrar com IA"}</button>
          <button className="btn primary" onClick={() => setEditing({ id: null })}>+ Novo produto</button>
        </div>
      </div>

      {products.length === 0 && (
        <div className="tip" data-testid="kit-start">
          <strong>Comece pelo modelo do seu ramo</strong>
          <span>Em um toque, o cardápio ganha as categorias e os complementos que lojas como a sua usam (ex.: adicionais do lanche, sabores e bordas da pizza). Depois é só colocar os produtos e os preços.</span>
          <div className="mt-8"><button className="btn sm primary" onClick={() => setKitOpen(true)}>Ver o modelo do meu ramo</button></div>
        </div>
      )}
      {noPhoto > 0 && (
        <div className="tip">
          <strong>{noPhoto === 1 ? "1 produto sem foto vende menos" : `${noPhoto} produtos sem foto vendem menos`}</strong>
          <span>Abra o produto e toque em &quot;Adicionar foto&quot;. A foto é diminuída sozinha para carregar rápido no celular.</span>
        </div>
      )}
      {alerts.length > 0 && (
        <div className="tip" data-testid="stock-alerts">
          <strong>{alerts.some((a) => a.kind === "estoque") ? "Estoque acabando" : "Validade para conferir"}</strong>
          <span>{alerts.slice(0, 6).map((a) => a.text).join(" · ")}{alerts.length > 6 ? ` · e mais ${alerts.length - 6}` : ""}</span>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {notice && <p className="muted" role="status">{notice}</p>}

      <div className="menu-cols">
        <nav className="cat-nav" aria-label="Categorias">
          {ordered.map((c) => {
            const isSub = !tops.includes(c);
            const siblings = isSub ? categories.filter((x) => x.parent_id === c.parent_id) : tops;
            const i = siblings.findIndex((x) => x.id === c.id);
            return (
            <div key={c.id} style={{ display: "flex", alignItems: "center", flexWrap: "wrap" }}>
              <button className={`cat-item${isSub ? " sub" : ""}${selected === c.id ? " active" : ""}`} style={{ flex: 1, opacity: c.active ? 1 : 0.5 }}
                      onClick={() => setSelected(c.id)} onDoubleClick={() => setEditingCategory(c)}>
                {c.name}{c.pizza_config ? <span className="tag ml-4" data-tone="accent">pizzas</span> : null}<span className="count">{products.filter((p) => p.category_id === c.id).length}</span>
              </button>
              {selected === c.id && (
                <div style={{ display: "flex", gap: 6, width: "100%", padding: "2px 6px 8px" }}>
                  <button className="btn sm" aria-label="Subir categoria" title="Subir na ordem do cardápio" disabled={i === 0} onClick={() => moveCategory(c, -1)}><Ico name="cima" size={14} /></button>
                  <button className="btn sm" aria-label="Descer categoria" title="Descer na ordem do cardápio" disabled={i === siblings.length - 1} onClick={() => moveCategory(c, 1)}><Ico name="baixo" size={14} /></button>
                  <button className="btn sm" aria-label="Editar categoria" title="Renomear ou esconder" onClick={() => setEditingCategory(c)}>Editar</button>
                </div>
              )}
            </div>
            );
          })}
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
          {!q && selectedCategory && (selectedCategory.pizza_config || /pizza/i.test(selectedCategory.name)) ? (
            <div className="tip" data-testid="pizza-banner">
              <strong>{selectedCategory.pizza_config ? "Pizzas montadas pelo assistente" : "Monte as pizzas com o assistente"}</strong>
              <span>{selectedCategory.pizza_config
                ? "Para mudar tamanhos, sabores, preços, massas e bordas, abra o assistente. Ele atualiza todas as pizzas desta categoria."
                : "Cadastre os tamanhos e uma tabela de sabores com o preço de cada tamanho. O app monta uma pizza por tamanho."}</span>
              <div className="mt-8"><button className="btn sm primary" onClick={() => setPizzaFor(selectedCategory)}>{selectedCategory.pizza_config ? "Abrir assistente de pizzas" : "Montar pizzas"}</button></div>
            </div>
          ) : null}
          {inCategory.length > 0 && (
            <BulkBar
              count={picked.length}
              allPicked={inCategory.every((p) => picked.includes(p.id))}
              onAll={(on) => setPicked(on ? [...new Set([...picked, ...inCategory.map((p) => p.id)])] : picked.filter((id) => !inCategory.some((p) => p.id === id)))}
              categories={ordered}
              sample={products.find((p) => picked.includes(p.id))?.price_cents ?? null}
              onApply={bulk}
            />
          )}
          {inCategory.length === 0 && <p className="empty">{q ? "Nenhum produto com esse nome ou código." : <>Nenhum produto aqui ainda. Toque em &quot;+ Novo produto&quot;.</>}</p>}
          {inCategory.map((p) => {
            const off = isSoldOut(p);
            return (
              <div key={p.id} className={`product-row${off || !p.active ? " off" : ""}`}>
                <input type="checkbox" checked={picked.includes(p.id)} aria-label={`Selecionar ${p.name}`}
                       onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((id) => id !== p.id))} />
                <div className="thumb">{p.photo_url ? <img src={p.photo_url} alt="" /> : "Sem foto"}</div>
                <div className="product-main" onClick={() => setEditing({ id: p.id })} role="button" tabIndex={0}
                     onKeyDown={(e) => e.key === "Enter" && setEditing({ id: p.id })}>
                  <strong>{p.name}</strong>
                  <div>
                    {[p.description, p.option_groups.length ? `${plural(p.option_groups.length, "grupo", "grupos")} de complementos` : null,
                      p.product_components.length ? `combo com ${plural(p.product_components.length, "produto", "produtos")}` : null, p.adults_only ? "só para maiores de 18" : null,
                      p.barcode ? `cód. ${p.barcode}` : null,
                      p.stock != null ? `estoque ${p.weight_step_grams ? formatGrams(p.stock) : p.stock}` : null, !p.active ? "escondido do app" : null]
                      .filter(Boolean).join(" · ")}
                  </div>
                </div>
                <div className="price">{priceLabel(p)}</div>
                <button className={`toggle ${off ? "t-muted" : "t-ok"}`} onClick={() => toggleSoldOut(p)} aria-pressed={!off}>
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
          segmentNames={segmentNames}
          defaultCategoryId={selected && selected !== "none" ? selected : null}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
      {importing && (
        <MenuImport
          storeId={store.id}
          categories={categories}
          products={products.map((p) => ({ id: p.id, name: p.name, priceCents: p.price_cents, active: p.active }))}
          onClose={() => setImporting(false)}
          onSaved={() => { setImporting(false); load(); }}
        />
      )}
      {sheet && <SheetImport storeId={store.id} onClose={() => setSheet(false)} onSaved={(msg) => { setSheet(false); setNotice(msg); load(); }} />}
      {turbo && (
        <MenuTurbo
          storeId={store.id}
          products={products}
          categories={categories}
          onOpen={(id) => { setTurbo(false); setEditing({ id }); }}
          onClose={() => setTurbo(false)}
          onSaved={load}
        />
      )}
      {editingCategory && (
        <CategoryEditor
          storeId={store.id}
          suggested={suggested}
          products={products}
          parents={tops.filter((c) => editingCategory === "new" || (c.id !== editingCategory.id))}
          hasChildren={editingCategory !== "new" && categories.some((c) => c.parent_id === editingCategory.id)}
          category={editingCategory === "new" ? null : editingCategory}
          nextPosition={categories.length}
          productCount={editingCategory === "new" ? 0 : products.filter((p) => p.category_id === editingCategory.id).length}
          onClose={() => setEditingCategory(null)}
          onSaved={(id, openPizza) => {
            setEditingCategory(null);
            if (id) setSelected(id);
            if (id && openPizza) setPizzaFor(categories.find((c) => c.id === id) ?? { id, name: openPizza, position: 0, active: true, available_from: null, available_to: null, parent_id: null, platform_category_id: null, pizza_config: null, suggested_ids: [] });
            load();
          }}
        />
      )}
      {setsOpen && (
        <OptionSetsDrawer storeId={store.id} products={miniProducts} categories={ordered} segmentNames={segmentNames}
          onClose={() => setSetsOpen(false)} onChanged={load} />
      )}
      {kitOpen && (
        <KitDrawer storeId={store.id} segmentNames={segmentNames} categories={categories} nextPosition={categories.length}
          onClose={() => setKitOpen(false)}
          onDone={async (msg, pizzaCat) => {
            setKitOpen(false);
            setNotice(msg);
            load();
            if (pizzaCat) {
              const { data } = await db.from("menu_categories").select("id, name, position, active, available_from, available_to, parent_id, platform_category_id, pizza_config, suggested_ids").eq("id", pizzaCat).single();
              if (data) { setSelected(data.id); setPizzaFor(data); }
            }
          }} />
      )}
      {pizzaFor && (
        <PizzaWizard category={pizzaFor} onClose={() => setPizzaFor(null)}
          onSaved={(msg) => { setSelected(pizzaFor.id); setPizzaFor(null); setNotice(msg); load(); }} />
      )}
    </>
  );
}

/** Barra de edição em massa: aparece em cima da lista e age sobre os produtos marcados. */
function BulkBar({ count, allPicked, onAll, categories, sample, onApply }: {
  count: number; allPicked: boolean; onAll: (on: boolean) => void; categories: Category[]; sample: number | null;
  onApply: (changes: BulkChanges, done: string) => void;
}) {
  const [percent, setPercent] = useState("");
  const [stock, setStock] = useState("");
  const pct = /^-?\d{1,3}$/.test(percent) ? Number(percent) : null;
  return (
    <div className="bulk-bar" data-testid="bulk-bar">
      <label className="check m-0">
        <input type="checkbox" checked={allPicked} onChange={(e) => onAll(e.target.checked)} aria-label="Selecionar todos da lista" />
        {count === 0 ? "Marque produtos para mudar vários de uma vez" : `${plural(count, "marcado", "marcados")}`}
      </label>
      {count > 0 && (
        <>
          <input className="input" value={percent} onChange={(e) => setPercent(e.target.value.replace(/[^\d-]/g, "").slice(0, 4))} placeholder="Preço: +10 ou -5" aria-label="Mudar o preço em %" />
          <button className="btn sm" disabled={pct == null || pct === 0 || pct < -90 || pct > 300}
                  title={pct != null && sample != null ? `Ex.: ${formatBRL(sample)} vira ${formatBRL(percentPriceCents(sample, pct))}` : "Digite a porcentagem. Ex.: 10 sobe 10%, -5 baixa 5%"}
                  onClick={() => { onApply({ price_percent: pct! }, `preço ${pct! > 0 ? "subiu" : "baixou"} ${Math.abs(pct!)}%.`); setPercent(""); }}>Aplicar % no preço</button>
          <input className="input" value={stock} onChange={(e) => setStock(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="Estoque" aria-label="Novo estoque" />
          <button className="btn sm" disabled={stock === ""} onClick={() => { onApply({ stock: Number(stock) }, `estoque ficou em ${stock}.`); setStock(""); }}>Definir estoque</button>
          <button className="btn sm" onClick={() => onApply({ active: true }, "aparecendo no app.")}>Mostrar no app</button>
          <button className="btn sm" onClick={() => onApply({ active: false }, "escondidos do app.")}>Esconder</button>
          <select className="input" value="" aria-label="Mover para a categoria" style={{ width: 170 }}
                  onChange={(e) => e.target.value && onApply({ category_id: e.target.value }, "mudaram de categoria.")}>
            <option value="">Mover para…</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.parent_id ? "— " : ""}{c.name}</option>)}
          </select>
        </>
      )}
    </div>
  );
}

function CategoryEditor({ storeId, category, nextPosition, productCount, suggested, parents, hasChildren, products, onClose, onSaved }: {
  storeId: string; category: Category | null; nextPosition: number; productCount: number;
  suggested: PlatformCategory[]; parents: Category[]; hasChildren: boolean; products: Product[];
  onClose: () => void; onSaved: (selectId: string | null, openPizzaName?: string) => void;
}) {
  const db = getSupabase();
  const [name, setName] = useState(category?.name ?? "");
  const [active, setActive] = useState(category?.active ?? true);
  const [parentId, setParentId] = useState(category?.parent_id ?? "");
  const [limited, setLimited] = useState(Boolean(category?.available_from));
  const [from, setFrom] = useState(category?.available_from?.slice(0, 5) ?? "06:00");
  const [to, setTo] = useState(category?.available_to?.slice(0, 5) ?? "11:00");
  const [suggestedIds, setSuggestedIds] = useState<string[]>(category?.suggested_ids ?? []);
  const [pizza, setPizza] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!name.trim()) return setError("Dê um nome à categoria.");
    setBusy(true);
    const fromList = suggested.find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
    const row = {
      name: name.trim(), active, available_from: limited ? from : null, available_to: limited ? to : null,
      parent_id: parentId || null, platform_category_id: fromList?.id ?? null, suggested_ids: suggestedIds,
    };
    const res = category
      ? await db.from("menu_categories").update(row).eq("id", category.id).select("id").single()
      : await db.from("menu_categories").insert({ ...row, store_id: storeId, position: nextPosition }).select("id").single();
    setBusy(false);
    if (res.error) return setError(/[çãéí]/.test(res.error.message) && res.error.message.length < 140 ? res.error.message : "Não foi possível salvar. Tente de novo.");
    onSaved(res.data.id, pizza ? name.trim() : undefined);
  }

  async function remove() {
    if (!category) return;
    const msg = productCount > 0
      ? `Apagar "${category.name}"? Os ${productCount} produtos dela ficam em "Sem categoria".`
      : `Apagar "${category.name}"?`;
    if (!(await askConfirm(msg, { ok: "Apagar", danger: true }))) return;
    setBusy(true);
    const { error: e } = await db.from("menu_categories").delete().eq("id", category.id);
    setBusy(false);
    if (e) return setError("Não foi possível apagar.");
    notify("Categoria apagada.");
    onSaved(null);
  }

  return (
    <Drawer onClose={onClose}>
      <div className="row">
        <h2 className="h1 fs-lg">{category ? "Editar categoria" : "Nova categoria"}</h2>
        <button className="btn sm" onClick={onClose}>Fechar</button>
      </div>
      <label className="field">Nome
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Hambúrgueres" autoFocus list="categorias-da-plataforma" />
        <datalist id="categorias-da-plataforma">{suggested.map((x) => <option key={x.id} value={x.name} />)}</datalist>
      </label>
      {suggested.length > 0 && !category ? (
        <div className="row-left fw" data-testid="category-suggestions">
          <span className="muted small-up">Sugestões do seu segmento:</span>
          {suggested.slice(0, 12).map((x) => <button key={x.id} className="btn sm" onClick={() => setName(x.name)}>{x.name}</button>)}
        </div>
      ) : null}
      {!hasChildren && parents.length > 0 ? (
        <label className="field">Fica dentro de (subcategoria)
          <select value={parentId} onChange={(e) => setParentId(e.target.value)} aria-label="Categoria principal">
            <option value="">Nenhuma: é uma categoria principal</option>
            {parents.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      ) : null}
      <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />Mostrar no app</label>
      <label className="check"><input type="checkbox" checked={limited} onChange={(e) => setLimited(e.target.checked)} />Só em alguns horários (ex.: café da manhã)</label>
      {limited && (
        <div className="fields-2">
          <label className="field">Das<input type="time" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="field">Até<input type="time" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
      )}
      {!category?.pizza_config ? (
        <label className="check" title="Tamanhos, sabores com preço por tamanho, massas e bordas">
          <input type="checkbox" checked={pizza} onChange={(e) => setPizza(e.target.checked)} />
          É uma categoria de pizzas: montar com o assistente depois de salvar
        </label>
      ) : <p className="muted small-up m-0">As pizzas desta categoria são montadas pelo assistente de pizzas.</p>}
      <SuggestionsPicker products={products} value={suggestedIds} onChange={setSuggestedIds}
        hint="Vale para os produtos desta categoria que não têm sugestão própria. Ex.: nos lanches, sugerir refrigerante e batata." />
      {error && <p className="error">{error}</p>}
      <div className="row">
        {category ? <button className="btn danger" onClick={remove} disabled={busy}>Apagar categoria</button> : <span />}
        <button className="btn primary" onClick={save} disabled={busy}>{busy ? "Salvando…" : "Salvar"}</button>
      </div>
    </Drawer>
  );
}
