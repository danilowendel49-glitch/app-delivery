"use client";

import {
  CUSTOM_FIELDS_MAX, CUSTOM_FIELD_TYPES, CUSTOM_FIELD_TYPE_LABEL, PRODUCT_SEGMENTS, PRODUCT_TEMPLATES, SALE_UNITS, SALE_UNIT_LABEL, WEIGHT_STEPS,
  cleanCustomFields, comboPriceCents, kitsForSegments, customFieldLines, describeGroupRule, formatBRL, formatGrams, gramsToKgText, kgTextToGrams, productMissingFields, promoEnded, promoInputToIso, promoIsoToInput,
  saleUnitSuffix, weightPriceCents, type CustomField, type CustomFieldType, type OptionPricing, type SaleUnit,
} from "@app/shared";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { SuggestionsPicker, loadOptionSets } from "./menu-easy";
import { MoneyInput } from "./money-input";
import { uploadMenuPhoto } from "./photo";
import { askConfirm, notify } from "@/lib/ask";
import { Loading } from "@/components/ui";
import { Ico } from "@/components/viz";

export type Category = { id: string; name: string };

type Option = {
  id: string; name: string; price_cents: number; active: boolean; stock: number | null; photo_url: string | null; isNew?: boolean;
  set_item_id?: string | null; description?: string | null;
};
type Group = {
  id: string; name: string; min_choices: number; max_choices: number; required: boolean; pricing: OptionPricing;
  options: Option[]; isNew?: boolean;
  /** Cópia de um complemento pronto (muda junto) ou bloco do assistente de pizzas. */
  set_id?: string | null; source_key?: string | null;
};
type SetChoice = Awaited<ReturnType<typeof loadOptionSets>>[number];
type Product = {
  id: string; name: string; description: string; price_cents: number | null; original_price_cents: number | null; promo_ends_at: string | null;
  category_id: string | null; photo_url: string | null; active: boolean; stock: number | null; is_drink: boolean; unit: string;
  barcode: string | null; adults_only: boolean;
  stock_min: number | null; weight_step_grams: number | null; weight_min_grams: number | null; expires_on: string | null; batch: string | null;
  available_from: string | null; available_to: string | null; custom_fields: CustomField[]; combo_discount_bp: number | null; print_description: boolean;
  suggested_ids: string[]; pizza_size: string | null;
};
const EXTRA_DEFAULTS = {
  stock_min: null, weight_step_grams: null, weight_min_grams: null, expires_on: null, batch: null,
  available_from: null, available_to: null, custom_fields: [] as CustomField[], combo_discount_bp: null, print_description: false,
  suggested_ids: [] as string[], pizza_size: null,
};
const onlyDigits = (v: string) => v.replace(/\D/g, "");
const intOrNull = (v: string) => (onlyDigits(v) === "" ? null : Number(onlyDigits(v)));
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
  options: ["P", "M", "G"].map((name) => ({ id: crypto.randomUUID(), name, price_cents: 0, active: true, stock: null, photo_url: null, isNew: true })),
});
const newOption = (): Option => ({ id: crypto.randomUUID(), name: "", price_cents: 0, active: true, stock: null, photo_url: null, isNew: true });

/** Painel lateral para criar ou editar um produto com fotos e complementos. */
export function ProductEditor({ storeId, productId, categories, defaultCategoryId, segmentNames = [], onClose, onSaved }: {
  storeId: string; productId: string | null; categories: Category[]; defaultCategoryId: string | null;
  /** Segmentos da loja: os modelos de produto do ramo aparecem primeiro. */
  segmentNames?: string[];
  onClose: () => void; onSaved: () => void;
}) {
  const db = getSupabase();
  const [product, setProduct] = useState<Product | null>(() =>
    productId ? null : {
      id: crypto.randomUUID(), name: "", description: "", price_cents: null, original_price_cents: null, promo_ends_at: null,
      category_id: defaultCategoryId, photo_url: null, active: true, stock: null, is_drink: false, unit: "unidade",
      barcode: null, adults_only: false, ...EXTRA_DEFAULTS,
    });
  const [components, setComponents] = useState<Component[]>([]);
  const [others, setOthers] = useState<Pick[]>([]);
  const [allProducts, setAllProducts] = useState<Pick[]>([]);
  const [optionSets, setOptionSets] = useState<SetChoice[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [removedGroups, setRemovedGroups] = useState<string[]>([]);
  const [removedOptions, setRemovedOptions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  // Estoque de produto por peso é digitado em quilos; o banco guarda em gramas
  const [stockKg, setStockKg] = useState("");
  const [stockMinKg, setStockMinKg] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Produtos da loja que podem entrar num combo (quem já é combo não entra em outro)
  useEffect(() => {
    db.from("products").select("id, name, price_cents, product_components!product_components_product_id_fkey(component_id)").eq("store_id", storeId).order("name")
      .then(({ data }) => {
        setOthers((data ?? []).filter((x) => x.product_components.length === 0).map(({ id, name, price_cents }) => ({ id, name, price_cents })));
        setAllProducts((data ?? []).map(({ id, name, price_cents }) => ({ id, name, price_cents })));
      });
    loadOptionSets(storeId).then(setOptionSets);
  }, [db, storeId]);

  useEffect(() => {
    if (!productId) return;
    db.from("products")
      .select("id, name, description, price_cents, original_price_cents, promo_ends_at, category_id, photo_url, active, stock, is_drink, unit, barcode, adults_only, stock_min, weight_step_grams, weight_min_grams, expires_on, batch, available_from, available_to, custom_fields, combo_discount_bp, print_description, suggested_ids, pizza_size, product_components!product_components_product_id_fkey(component_id, quantity, position), option_groups(id, name, min_choices, max_choices, required, pricing, position, set_id, source_key, options(id, name, price_cents, active, position, stock, photo_url, set_item_id, description))")
      .eq("id", productId).single()
      .then(({ data }) => {
        if (!data) return setError("Produto não encontrado.");
        const { option_groups, product_components, ...p } = data;
        setProduct({ ...p, description: p.description ?? "", custom_fields: cleanCustomFields(p.custom_fields) });
        setStockKg(gramsToKgText(p.stock));
        setStockMinKg(gramsToKgText(p.stock_min));
        setComponents([...product_components].sort((a, b) => a.position - b.position).map(({ component_id, quantity }) => ({ component_id, quantity })));
        setGroups(
          [...option_groups].sort((a, b) => a.position - b.position).map(({ options, ...g }) => ({
            ...g, options: [...options].sort((a, b) => a.position - b.position),
          })),
        );
      });
  }, [db, productId]);

  if (!product) return <Drawer onClose={onClose}>{error ? <p className="error">{error}</p> : <Loading rows={6} />}</Drawer>;

  const set = (patch: Partial<Product>) => setProduct({ ...product, ...patch });
  const setGroup = (i: number, patch: Partial<Group>) => setGroups(groups.map((g, j) => (j === i ? { ...g, ...patch } : g)));
  const setOption = (gi: number, oi: number, patch: Partial<Option>) =>
    setGroup(gi, { options: groups[gi]!.options.map((o, j) => (j === oi ? { ...o, ...patch } : o)) });

  const pickOf = (id: string) => others.find((x) => x.id === id);
  const comboSum = components.reduce((n, c) => n + (pickOf(c.component_id)?.price_cents ?? 0) * c.quantity, 0);
  const byWeight = product.unit === "kg" && product.weight_step_grams != null;
  // Combo com desconto sobre a soma: o preço é calculado, a loja não digita
  const comboAuto = components.length > 0 && product.combo_discount_bp != null;
  const shownPrice = comboAuto ? comboPriceCents(comboSum, product.combo_discount_bp!) : product.price_cents;
  // Oferta: tem preço antigo maior que o de agora (no combo com desconto o preço é calculado e não volta)
  const hasOffer = !comboAuto && product.original_price_cents != null && shownPrice != null && product.original_price_cents > shownPrice;
  const setField = (i: number, patch: Partial<CustomField>) =>
    set({ custom_fields: product.custom_fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });

  const missing = productMissingFields({
    name: product.name, priceCents: shownPrice,
    groups: groups.map((g) => ({ name: g.name, min: g.min_choices, max: g.max_choices, required: g.required, options: g.options })),
  });

  const preferred = [...new Set(kitsForSegments(segmentNames).map((k) => k.templateSegment))];
  const segmentOrder = [...preferred, ...PRODUCT_SEGMENTS.filter((x) => !preferred.includes(x))];
  const isPizza = Boolean(product.pizza_size);
  const locked = (g: Group) => Boolean(g.set_id) || Boolean(g.source_key?.startsWith("pizza:"));

  // Complemento pronto: entra como cópia ligada (muda junto quando a loja edita o complemento pronto)
  function addSet(id: string) {
    const st = optionSets.find((x) => x.id === id);
    if (!st) return;
    setGroups([...groups, {
      id: crypto.randomUUID(), name: st.name, min_choices: st.min_choices, max_choices: st.max_choices, required: st.required, pricing: st.pricing,
      set_id: st.id, isNew: true,
      options: st.items.map((i) => ({ id: crypto.randomUUID(), name: i.name, description: i.description, price_cents: i.price_cents, active: i.active, stock: null, photo_url: null, set_item_id: i.id, isNew: true })),
    }]);
  }

  // Modelo do segmento: preenche a unidade e os blocos de escolha. A loja ajusta tudo antes de publicar.
  async function applyTemplate(key: string) {
    const t = PRODUCT_TEMPLATES.find((x) => x.key === key);
    if (!t) return;
    if (groups.length > 0 && !(await askConfirm("Os blocos de escolha deste produto vão ser trocados pelos do modelo.", { title: "Trocar pelos do modelo?", ok: "Trocar" }))) return;
    setRemovedGroups([...removedGroups, ...groups.filter((g) => !g.isNew).map((g) => g.id)]);
    set({ unit: t.unit, is_drink: !!t.isDrink });
    setGroups(t.groups.map((g) => ({
      id: crypto.randomUUID(), name: g.name, min_choices: g.min, max_choices: g.max, required: g.required, pricing: g.pricing, isNew: true,
      options: g.options.map((name) => ({ id: crypto.randomUUID(), name, price_cents: 0, active: true, stock: null, photo_url: null, isNew: true })),
    })));
  }

  function validate(): string | null {
    if (!product!.name.trim()) return "Dê um nome ao produto.";
    if (shownPrice == null) return "Informe o preço.";
    if (hasOffer && promoEnded(product!.promo_ends_at)) return "A hora para a oferta acabar precisa ser no futuro. Se a oferta já acabou, apague o preço antigo.";
    if (Boolean(product!.available_from) !== Boolean(product!.available_to)) return "No horário de venda, preencha o começo e o fim.";
    if (byWeight && product!.weight_min_grams != null && product!.weight_min_grams % product!.weight_step_grams! !== 0) return "O peso mínimo precisa seguir o passo escolhido (ex.: de 100 em 100 g, mínimo 200 g).";
    if (product!.custom_fields.some((f) => !f.label.trim())) return "Todo campo próprio precisa de um nome.";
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
        price_cents: shownPrice!, original_price_cents: p.original_price_cents, promo_ends_at: hasOffer ? p.promo_ends_at : null, category_id: p.category_id,
        photo_url: p.photo_url, active: p.active, is_drink: p.is_drink, unit: p.unit,
        stock: byWeight ? kgTextToGrams(stockKg) : p.stock, stock_min: byWeight ? kgTextToGrams(stockMinKg) : p.stock_min,
        barcode: p.barcode || null, adults_only: p.adults_only,
        weight_step_grams: byWeight ? p.weight_step_grams : null, weight_min_grams: byWeight ? p.weight_min_grams : null,
        expires_on: p.expires_on || null, batch: p.batch?.trim() || null,
        available_from: p.available_from || null, available_to: p.available_to || null,
        custom_fields: cleanCustomFields(p.custom_fields), print_description: p.print_description,
        // O desconto entra depois que a lista do combo está gravada, para o banco já calcular o preço certo
        combo_discount_bp: null,
        suggested_ids: p.suggested_ids,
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
      if (comboAuto) {
        const { error: ec3 } = await db.from("products").update({ combo_discount_bp: p.combo_discount_bp }).eq("id", p.id);
        if (ec3) throw ec3;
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
          set_id: g.set_id ?? null,
        })));
        if (e2) throw e2;
        const options = groups.flatMap((g) => g.options.map((o, i) => ({
          id: o.id, group_id: g.id, name: o.name.trim(), price_cents: o.price_cents, active: o.active, position: i,
          stock: o.stock, photo_url: o.photo_url, set_item_id: g.set_id ? (o.set_item_id ?? null) : null, description: o.description ?? null,
        })));
        if (options.length) {
          const { error: e3 } = await db.from("options").upsert(options);
          if (e3) throw e3;
        }
      }
      onSaved();
    } catch (e) {
      // As regras do combo vêm do banco já em português
      const msg = e && typeof e === "object" && "message" in e ? String((e as { message: string }).message) : "";
      setError(/combo|sugerir|sugest|complemento pronto/i.test(msg) ? msg : "Não foi possível salvar. Confira a internet e tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!productId || !(await askConfirm(`Apagar "${product!.name}"? Pedidos antigos continuam com o nome e o preço da época.`, { ok: "Apagar", danger: true }))) return;
    setBusy(true);
    const { error: e } = await db.from("products").delete().eq("id", productId);
    setBusy(false);
    if (e) return setError("Não foi possível apagar. Você pode desligar o produto em vez de apagar.");
    notify("Produto apagado.");
    onSaved();
  }

  async function duplicate() {
    if (!productId) return;
    setBusy(true);
    const { error: e } = await db.rpc("store_duplicate_product", { product_id: productId });
    setBusy(false);
    if (e) return setError("Não foi possível duplicar. Tente de novo.");
    onSaved();
  }

  async function pickOptionPhoto(gi: number, oi: number, file: File | undefined) {
    if (!file) return;
    setPhotoBusy(true);
    setError(null);
    try {
      setOption(gi, oi, { photo_url: await uploadMenuPhoto(storeId, file) });
    } catch {
      setError("Não foi possível enviar a foto. Use JPG ou PNG de até 2 MB.");
    } finally {
      setPhotoBusy(false);
    }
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
        <h2 className="h1 fs-lg">{productId ? "Editar produto" : "Novo produto"}</h2>
        <div className="row-left">
          {productId ? <button className="btn sm" onClick={duplicate} disabled={busy} title="Cria uma cópia escondida do app, para você ajustar">Duplicar</button> : null}
          <button className="btn sm" onClick={onClose}>Fechar</button>
        </div>
      </div>

      {!productId ? (
        <label className="field">Começar por um modelo do segmento
          <select value="" onChange={(e) => void applyTemplate(e.target.value)} aria-label="Modelo do segmento">
            <option value="">Do zero (sem modelo)</option>
            {segmentOrder.map((seg) => (
              <optgroup key={seg} label={preferred.includes(seg) ? `${seg} (seu ramo)` : seg}>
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
        <input value={product.name} onChange={(e) => set({ name: e.target.value })} placeholder="Ex.: Combo da casa" />
      </label>
      <label className="field">Descrição
        <textarea rows={2} value={product.description} onChange={(e) => set({ description: e.target.value })}
                  placeholder="Ex.: o que vem no produto, tamanho e acompanhamento" />
      </label>
      <div className="fields-2">
        <label className="field">{byWeight ? "Preço do quilo (R$)" : "Preço (R$)"}
          {comboAuto
            ? <input value={formatBRL(shownPrice ?? 0)} disabled aria-label="Preço calculado do combo" />
            : <MoneyInput value={product.price_cents} onChange={(v) => set({ price_cents: v })} />}
        </label>
        <label className="field">Preço antigo, riscado (opcional)
          <MoneyInput value={product.original_price_cents} onChange={(v) => set({ original_price_cents: v })} placeholder="" />
        </label>
      </div>
      {hasOffer ? (
        <label className="field">A oferta acaba em (opcional)
          <input type="datetime-local" value={promoIsoToInput(product.promo_ends_at)} onChange={(e) => set({ promo_ends_at: promoInputToIso(e.target.value) })} />
          <span className="small muted">Com a hora marcada, o cliente vê até quando vale e o preço volta sozinho para {formatBRL(product.original_price_cents!)}. Vazio, a oferta fica até você mudar.</span>
        </label>
      ) : null}
      <div className="fields-2">
        <label className="field">Categoria
          <select value={product.category_id ?? ""} onChange={(e) => set({ category_id: e.target.value || null })}>
            <option value="">Sem categoria</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="field">Unidade de venda
          <select value={product.unit} onChange={(e) => set({ unit: e.target.value, ...(e.target.value === "kg" ? {} : { weight_step_grams: null, weight_min_grams: null }) })} aria-label="Unidade de venda">
            {SALE_UNITS.map((u: SaleUnit) => <option key={u} value={u}>{SALE_UNIT_LABEL[u]}</option>)}
          </select>
        </label>
      </div>
      {product.unit === "kg" ? (
        <div className="group-box">
          <label className="check">
            <input type="checkbox" checked={byWeight} onChange={(e) => set(e.target.checked ? { weight_step_grams: 100, weight_min_grams: 100 } : { weight_step_grams: null, weight_min_grams: null })} />
            O cliente escolhe o peso (ex.: 350 g) e paga pelo peso
          </label>
          {byWeight ? (
            <>
              <div className="fields-2">
                <label className="field">O peso anda de
                  <select value={product.weight_step_grams ?? 100} aria-label="Passo do peso"
                          onChange={(e) => set({ weight_step_grams: Number(e.target.value), weight_min_grams: Math.max(Number(e.target.value), product.weight_min_grams ?? 0) })}>
                    {WEIGHT_STEPS.map((g) => <option key={g} value={g}>{formatGrams(g)} em {formatGrams(g)}</option>)}
                  </select>
                </label>
                <label className="field">Peso mínimo (gramas)
                  <input inputMode="numeric" value={product.weight_min_grams ?? ""} aria-label="Peso mínimo em gramas"
                         onChange={(e) => set({ weight_min_grams: intOrNull(e.target.value) })} />
                </label>
              </div>
              {product.price_cents != null ? (
                <p className="muted small-up m-0">
                  Exemplo: {formatGrams(product.weight_min_grams ?? product.weight_step_grams!)} sai por {formatBRL(weightPriceCents(product.price_cents, product.weight_min_grams ?? product.weight_step_grams!))}.
                </p>
              ) : null}
            </>
          ) : <p className="muted small-up m-0">Desmarcado, o cliente compra de quilo em quilo.</p>}
        </div>
      ) : null}
      <div className="fields-2">
        {byWeight ? (
          <>
            <label className="field">Estoque em quilos (vazio = sem controle)
              <input inputMode="decimal" value={stockKg} onChange={(e) => setStockKg(e.target.value.replace(/[^\d.,]/g, ""))} aria-label="Estoque em quilos" />
            </label>
            <label className="field">Avisar quando chegar a (quilos)
              <input inputMode="decimal" value={stockMinKg} onChange={(e) => setStockMinKg(e.target.value.replace(/[^\d.,]/g, ""))} aria-label="Estoque mínimo em quilos" />
            </label>
          </>
        ) : (
          <>
            <label className="field">Estoque (vazio = sem controle)
              <input inputMode="numeric" value={product.stock ?? ""} aria-label="Estoque" onChange={(e) => set({ stock: intOrNull(e.target.value) })} />
            </label>
            <label className="field">Avisar quando chegar a
              <input inputMode="numeric" value={product.stock_min ?? ""} aria-label="Estoque mínimo" placeholder="Ex.: 5" onChange={(e) => set({ stock_min: intOrNull(e.target.value) })} />
            </label>
          </>
        )}
      </div>
      <p className="muted small-up m-0">Com estoque preenchido, cada pedido baixa a quantidade sozinho, e pedido cancelado antes da coleta devolve.</p>
      <div className="fields-2">
        <label className="field">Validade (opcional)
          <input type="date" value={product.expires_on ?? ""} onChange={(e) => set({ expires_on: e.target.value || null })} aria-label="Validade" />
        </label>
        <label className="field">Lote (opcional)
          <input value={product.batch ?? ""} maxLength={40} onChange={(e) => set({ batch: e.target.value })} aria-label="Lote" />
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={Boolean(product.available_from)} aria-label="Vender só em alguns horários"
               onChange={(e) => set(e.target.checked ? { available_from: "06:00", available_to: "11:00" } : { available_from: null, available_to: null })} />
        Vender só em alguns horários (ex.: café da manhã)
      </label>
      {product.available_from ? (
        <div className="fields-2">
          <label className="field">Das<input type="time" value={product.available_from.slice(0, 5)} onChange={(e) => set({ available_from: e.target.value })} /></label>
          <label className="field">Até<input type="time" value={(product.available_to ?? "").slice(0, 5)} onChange={(e) => set({ available_to: e.target.value })} /></label>
        </div>
      ) : null}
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
      <label className="check" title="A cozinha lê a descrição junto do item, na tela do pedido e no papel">
        <input type="checkbox" checked={product.print_description} onChange={(e) => set({ print_description: e.target.checked })} />
        Mostrar a descrição no pedido e na comanda impressa
      </label>
      <label className="field">Código de barras (opcional)
        <input inputMode="numeric" value={product.barcode ?? ""} placeholder="Ex.: 7891234567895"
               onChange={(e) => set({ barcode: e.target.value.replace(/\D/g, "").slice(0, 14) || null })} />
      </label>

      <div className="row">
        <h3 className="m-0">Campos próprios</h3>
        <button className="btn sm" disabled={product.custom_fields.length >= CUSTOM_FIELDS_MAX}
                onClick={() => set({ custom_fields: [...product.custom_fields, { label: "", type: "text", value: "" }] })}>+ Campo</button>
      </div>
      {product.custom_fields.length === 0 ? <p className="muted m-0">Ex.: voltagem, cor, tecido, peso da embalagem. O cliente vê na página do produto.</p> : null}
      {product.custom_fields.map((f, i) => (
        <div key={i} className="option-row fields">
          <input value={f.label} placeholder="Nome do campo" aria-label="Nome do campo" maxLength={40} onChange={(e) => setField(i, { label: e.target.value })} />
          <select className="input" value={f.type} aria-label="Tipo do campo"
                  onChange={(e) => setField(i, { type: e.target.value as CustomFieldType, value: e.target.value === "bool" ? "true" : "" })}>
            {CUSTOM_FIELD_TYPES.map((t) => <option key={t} value={t}>{CUSTOM_FIELD_TYPE_LABEL[t]}</option>)}
          </select>
          {f.type === "bool" ? (
            <select className="input" value={f.value === "true" ? "true" : "false"} aria-label="Valor do campo" onChange={(e) => setField(i, { value: e.target.value })}>
              <option value="true">Sim</option><option value="false">Não</option>
            </select>
          ) : (
            <input value={f.value} aria-label="Valor do campo" maxLength={120} inputMode={f.type === "number" ? "decimal" : undefined}
                   placeholder={f.type === "list" ? "Separe com ; (110 V; 220 V)" : "Valor"}
                   onChange={(e) => setField(i, { value: f.type === "number" ? e.target.value.replace(/[^\d.,-]/g, "") : e.target.value })} />
          )}
          <button className="btn sm danger" aria-label="Remover campo" onClick={() => set({ custom_fields: product.custom_fields.filter((_, j) => j !== i) })}><Ico name="fechar" size={14} /></button>
        </div>
      ))}

      <div className="row">
        <h3 className="m-0">Combo</h3>
      </div>
      <p className="muted small-up m-0">
        Para vender vários produtos juntos por um preço só, escolha aqui o que o combo inclui. O preço do combo é o preço deste produto.
      </p>
      {components.map((c, i) => (
        <div key={c.component_id} className="row-left">
          <input className="input" style={{ width: 72 }} inputMode="numeric" aria-label="Quantidade no combo" value={c.quantity}
                 onChange={(e) => setComponents(components.map((x, j) => (j === i ? { ...x, quantity: Math.min(20, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1)) } : x)))} />
          <span className="flex-1">{pickOf(c.component_id)?.name ?? "Produto"}</span>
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
      {components.length > 0 ? (
        <div className="group-box">
          <label className="check">
            <input type="radio" name="combo-preco" checked={!comboAuto} onChange={() => set({ combo_discount_bp: null })} />
            Preço próprio (o que está no campo Preço)
          </label>
          <label className="check">
            <input type="radio" name="combo-preco" checked={comboAuto} onChange={() => set({ combo_discount_bp: product.combo_discount_bp ?? 1000 })} />
            Desconto sobre a soma dos produtos
          </label>
          {comboAuto ? (
            <label className="field">Desconto (%)
              <input inputMode="numeric" aria-label="Desconto do combo em %" value={Math.round(product.combo_discount_bp! / 100)}
                     onChange={(e) => set({ combo_discount_bp: Math.min(90, Math.max(1, Number(onlyDigits(e.target.value)) || 1)) * 100 })} />
            </label>
          ) : null}
          {shownPrice != null ? (
            <p className="muted small-up m-0">
              Separados, esses produtos somam {formatBRL(comboSum)}.{" "}
              {comboSum > shownPrice ? `No combo o cliente paga ${formatBRL(shownPrice)} e economiza ${formatBRL(comboSum - shownPrice)}.` : "O combo não está mais barato que comprar separado."}
              {comboAuto ? " Se o preço de um produto mudar, o combo acompanha sozinho." : ""}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="row">
        <h3 className="m-0">Blocos de escolha</h3>
        <div className="row-left">
          {optionSets.length > 0 && !isPizza ? (
            <select className="input" value="" aria-label="Usar complemento pronto" style={{ width: 230 }} onChange={(e) => e.target.value && addSet(e.target.value)}>
              <option value="">+ Complemento pronto</option>
              {optionSets.filter((st) => !groups.some((g) => g.set_id === st.id)).map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
            </select>
          ) : null}
          <button className="btn sm" title="Tamanhos com preços diferentes, como P, M e G" onClick={() => setGroups([...groups, sizeGroup()])}>+ Tamanhos</button>
          <button className="btn sm" onClick={() => setGroups([...groups, newGroup()])}>+ Bloco de escolha</button>
        </div>
      </div>
      {groups.length === 0 && <p className="muted m-0">Ex.: &quot;Escolha a bebida&quot;, &quot;Adicionais&quot;, &quot;Sabores da pizza&quot;. Blocos usados em vários produtos ficam melhores em Complementos prontos.</p>}
      {isPizza && <div className="tip"><strong>Pizza do assistente</strong><span>Sabores, preços, massas e bordas mudam no botão &quot;Abrir assistente de pizzas&quot; da categoria. Aqui você muda foto, nome visível e o resto.</span></div>}
      {groups.map((g, gi) => locked(g) ? (
        <div key={g.id} className="group-box" data-testid="locked-group" style={{ background: "var(--soft)" }}>
          <div className="row">
            <div>
              <strong>{g.name}</strong>{" "}
              <span className="tag" data-tone="accent">{g.set_id ? "complemento pronto" : "assistente de pizzas"}</span>
              <div className="muted small-up">{describeGroupRule({ min: g.min_choices, max: g.max_choices, required: g.required })}</div>
            </div>
            <div className="row-left">
              <button className="btn sm" disabled={gi === 0} onClick={() => setGroups(swap(groups, gi, gi - 1))} aria-label="Subir"><Ico name="cima" size={14} /></button>
              <button className="btn sm" disabled={gi === groups.length - 1} onClick={() => setGroups(swap(groups, gi, gi + 1))} aria-label="Descer"><Ico name="baixo" size={14} /></button>
              {g.set_id ? <button className="btn sm" title="Vira um bloco só deste produto, que não muda mais junto" onClick={() => setGroup(gi, { set_id: null, options: g.options.map((o) => ({ ...o, set_item_id: null })) })}>Editar só aqui</button> : null}
              {g.set_id ? <button className="btn sm danger" onClick={() => { if (!g.isNew) setRemovedGroups([...removedGroups, g.id]); setGroups(groups.filter((_, j) => j !== gi)); }}>Tirar</button> : null}
            </div>
          </div>
          <div className="muted small-up">{g.options.map((o) => `${o.name}${o.price_cents > 0 ? ` (${g.pricing === "soma" ? "+ " : ""}${formatBRL(o.price_cents)})` : ""}${o.active ? "" : " (esgotado)"}`).join(" · ")}</div>
          {g.set_id ? <span className="muted fs-xs">Para mudar nomes e preços em todos os produtos, use o botão &quot;Complementos prontos&quot; do cardápio.</span> : null}
        </div>
      ) : (
        <div key={g.id} className="group-box">
          <div className="row">
            <input className="field" style={{ flex: 1, font: "inherit", fontWeight: 700, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--surface)", color: "var(--text)" }}
                   value={g.name} placeholder="Nome do grupo" onChange={(e) => setGroup(gi, { name: e.target.value })} />
            <button className="btn sm" disabled={gi === 0} onClick={() => setGroups(swap(groups, gi, gi - 1))} aria-label="Subir"><Ico name="cima" size={14} /></button>
            <button className="btn sm" disabled={gi === groups.length - 1} onClick={() => setGroups(swap(groups, gi, gi + 1))} aria-label="Descer"><Ico name="baixo" size={14} /></button>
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
          <p className="muted m-0 fs-xs">
            O cliente vê: {describeGroupRule({ min: g.min_choices, max: g.max_choices, required: g.required })}
          </p>
          {g.options.map((o, oi) => (
            <div key={o.id} className="option-row vars">
              <input value={o.name} placeholder="Opção" onChange={(e) => setOption(gi, oi, { name: e.target.value })} />
              <MoneyInput value={o.price_cents} onChange={(v) => setOption(gi, oi, { price_cents: v ?? 0 })} />
              <input inputMode="numeric" value={o.stock ?? ""} placeholder="Estoque" aria-label={`Estoque de ${o.name || "opção"}`} title="Estoque desta opção (vazio = sem controle)"
                     style={{ width: 84 }} onChange={(e) => setOption(gi, oi, { stock: intOrNull(e.target.value) })} />
              <label className="btn sm" title={o.photo_url ? "Trocar a foto desta opção" : "Foto desta opção (ex.: a cor)"} style={{ display: "inline-flex", alignItems: "center", padding: o.photo_url ? 2 : undefined }}>
                {o.photo_url ? <img src={o.photo_url} alt="" style={{ width: 28, height: 28, borderRadius: 6, objectFit: "cover" }} /> : "Foto"}
                <input type="file" accept="image/*" hidden aria-label={`Foto de ${o.name || "opção"}`} onChange={(e) => pickOptionPhoto(gi, oi, e.target.files?.[0])} />
              </label>
              <label className="check" title="Disponível">
                <input type="checkbox" checked={o.active} onChange={(e) => setOption(gi, oi, { active: e.target.checked })} />
              </label>
              <button className="btn sm danger" aria-label="Remover opção" onClick={() => {
                if (!o.isNew) setRemovedOptions([...removedOptions, o.id]);
                setGroup(gi, { options: g.options.filter((_, j) => j !== oi) });
              }}><Ico name="fechar" size={14} /></button>
            </div>
          ))}
          <button className="btn sm" onClick={() => setGroup(gi, { options: [...g.options, newOption()] })}>+ Opção</button>
          {g.options.some((o) => o.price_cents > 0) && (
            <p className="muted m-0 fs-xs">
              Opções de {formatBRL(Math.min(...g.options.map((o) => o.price_cents)))} a {formatBRL(Math.max(...g.options.map((o) => o.price_cents)))}
            </p>
          )}
        </div>
      ))}

      <SuggestionsPicker products={allProducts} value={product.suggested_ids} excludeId={product.id} onChange={(ids) => set({ suggested_ids: ids })}
        hint="O cliente vê estas sugestões logo depois de pôr este produto na sacola. Ex.: com o lanche, sugerir a bebida e a batata. Sem nada aqui, vale a sugestão da categoria." />

      <div className="group-box" data-testid="product-preview">
        <p className="muted m-0 fs-xs">Como o cliente vai ver</p>
        <div className="photo-box">
          <div className="thumb">{product.photo_url ? <img src={product.photo_url} alt="" /> : "Sem foto"}</div>
          <div>
            <strong>{product.name.trim() || "Nome do produto"}</strong>
            {product.description.trim() ? <div className="muted small-up">{product.description.trim()}</div> : null}
            <div><strong>{shownPrice != null ? `${formatBRL(shownPrice)}${saleUnitSuffix(product.unit)}` : "Sem preço"}</strong></div>
            {customFieldLines(product.custom_fields).map((l) => <div key={l} className="muted small-up">{l}</div>)}
            {product.available_from && product.available_to ? <div className="muted small-up">Vendido das {product.available_from.slice(0, 5)} às {product.available_to.slice(0, 5)}</div> : null}
          </div>
        </div>
        {!product.photo_url ? <p className="muted m-0 fs-xs">Produto com foto vende mais. Envie uma foto quando puder.</p> : null}
        {groups.map((g) => (
          <div key={g.id} className="small-up">
            <strong>{g.name.trim() || "Bloco sem nome"}</strong> · {describeGroupRule({ min: g.min_choices, max: g.max_choices, required: g.required })}
            <div className="muted">{g.options.filter((o) => o.active).map((o) => `${o.name || "opção"}${o.price_cents > 0 ? ` (+ ${formatBRL(o.price_cents)})` : ""}`).join(" · ") || "sem opções"}</div>
          </div>
        ))}
      </div>

      {missing.length > 0 ? <p className="muted m-0">Para publicar, falta: {missing.join("; ")}.</p> : null}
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
