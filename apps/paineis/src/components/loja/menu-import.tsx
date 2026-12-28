"use client";

import {
  buildImportRows, formatBRL, importBlockers, missingFromReading, normalizeImportedMenu, planMenuImport, startingPriceCents,
  type ExistingCategory, type ExistingProduct, type PlannedProduct,
} from "@app/shared";
import { useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { MoneyInput } from "./money-input";
import { shrink } from "./photo";
import { Drawer } from "./product-editor";

const MAX_FILES = 8;
const MAX_PDF_BYTES = 8 * 1024 * 1024;

type Row = PlannedProduct & { key: string; checked: boolean };

/** Lê um arquivo como base64 (sem o começo "data:..."). */
const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo"));
    reader.readAsDataURL(blob);
  });

const groupSummary = (p: PlannedProduct) =>
  p.groups.map((g) => `${g.name} (${g.options.length} ${g.options.length === 1 ? "opção" : "opções"})`).join(" · ");

/**
 * Cadastro de produtos com inteligência artificial: a loja envia o cardápio (foto, PDF, texto ou link),
 * confere o que foi lido e só então salva. Nada vai para o app sem passar pela revisão.
 */
export function MenuImport({ storeId, categories, products, onClose, onSaved }: {
  storeId: string; categories: ExistingCategory[]; products: (ExistingProduct & { active: boolean })[]; onClose: () => void; onSaved: () => void;
}) {
  const db = getSupabase();
  const [files, setFiles] = useState<File[]>([]);
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [doubts, setDoubts] = useState<string[]>([]);
  const [simulated, setSimulated] = useState(false);
  const [publish, setPublish] = useState(true);
  // "Atualizar": esconde o que não mudou e mostra o que sumiu do cardápio novo (a loja escolhe se pausa)
  const [onlyChanged, setOnlyChanged] = useState(products.length > 0);
  const [gone, setGone] = useState<{ id: string; name: string; pause: boolean }[]>([]);

  function addFiles(list: FileList | File[] | null) {
    if (!list) return;
    const picked = [...list].filter((f) => f.type.startsWith("image/") || f.type === "application/pdf");
    if (picked.length === 0) return setError("Envie fotos (JPG, PNG) ou PDF.");
    const next = [...files, ...picked];
    if (next.length > MAX_FILES) setError(`São no máximo ${MAX_FILES} arquivos por vez. Fiquei com os primeiros.`);
    else setError(null);
    setFiles(next.slice(0, MAX_FILES));
  }

  async function read() {
    if (files.length === 0 && !text.trim() && !link.trim()) return setError("Envie uma foto, um PDF, o texto ou o link do cardápio.");
    setError(null);
    setBusy(true);
    try {
      const payload: { media_type: string; data: string }[] = [];
      for (const f of files) {
        if (f.type === "application/pdf") {
          if (f.size > MAX_PDF_BYTES) throw new Error(`O PDF "${f.name}" passa de 8 MB. Envie menos páginas ou tire fotos.`);
          payload.push({ media_type: "application/pdf", data: await toBase64(f) });
        } else {
          // Foto diminuída no navegador: carrega rápido no 4G e continua legível para a leitura.
          payload.push({ media_type: "image/jpeg", data: await toBase64(await shrink(f, 2000)) });
        }
      }
      const { data, error: e } = await db.functions.invoke("importar-cardapio", {
        body: { store_id: storeId, files: payload, text: text.trim(), link: link.trim() },
      });
      if (e) {
        const detail = await (e as { context?: Response }).context?.json?.().catch(() => null);
        const status = (e as { context?: Response }).context?.status;
        if (typeof detail?.error === "string") throw new Error(detail.error);
        // 404/501/503: a função ainda não foi publicada ou a chave não foi colocada.
        if (status && [404, 501, 503].includes(status)) throw new Error("A leitura com IA ainda não foi ligada pela cidade. Cadastre pelo Cadastro fácil ou importe a planilha.");
        throw new Error("Não foi possível ler o cardápio. Confira a internet e tente de novo.");
      }
      const menu = normalizeImportedMenu(data?.menu);
      const plan = planMenuImport(menu, products);
      if (plan.length === 0) throw new Error(menu.doubts[0] ?? "Não achei produtos nesse material. Tente uma foto mais nítida ou cole o texto.");
      setRows(plan.map((p, i) => ({ ...p, key: String(i), checked: p.action !== "igual" && importBlockers(p).length === 0 })));
      setDoubts(menu.doubts);
      setGone(missingFromReading(menu, products).map((p) => ({ id: p.id, name: p.name, pause: false })));
      setSimulated(data?.simulated === true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível ler o cardápio.");
    } finally {
      setBusy(false);
    }
  }

  const patch = (key: string, change: Partial<Row>) => setRows((cur) => cur!.map((r) => (r.key === key ? { ...r, ...change } : r)));

  async function save() {
    const selected = rows!.filter((r) => r.checked);
    const built = buildImportRows({ storeId, selected, categories, publish, newId: () => crypto.randomUUID() });
    setError(null);
    setBusy(true);
    try {
      if (built.categories.length) {
        const { error: e } = await db.from("menu_categories").insert(built.categories);
        if (e) throw e;
      }
      if (built.products.length) {
        const { error: e } = await db.from("products").insert(built.products);
        if (e) throw e;
      }
      if (built.groups.length) {
        const { error: e } = await db.from("option_groups").insert(built.groups);
        if (e) throw e;
      }
      if (built.options.length) {
        const { error: e } = await db.from("options").insert(built.options);
        if (e) throw e;
      }
      for (const u of built.priceUpdates) {
        const { error: e } = await db.from("products").update({ price_cents: u.price_cents }).eq("id", u.id);
        if (e) throw e;
      }
      const toPause = gone.filter((g) => g.pause).map((g) => g.id);
      if (toPause.length) {
        const { error: e } = await db.from("products").update({ active: false }).in("id", toPause).eq("store_id", storeId);
        if (e) throw e;
      }
      onSaved();
    } catch {
      setError("Não foi possível salvar tudo. Confira a internet, feche e veja o cardápio antes de tentar de novo.");
      setBusy(false);
    }
  }

  // ---------------- Passo 1: enviar ----------------
  if (!rows) {
    return (
      <Drawer onClose={busy ? () => {} : onClose}>
        <div className="row">
          <h2 className="h1 fs-lg">{products.length ? "Atualizar com IA" : "Cadastrar com IA"}</h2>
          <button className="btn sm" onClick={onClose} disabled={busy}>Fechar</button>
        </div>
        <p className="muted m-0">
          Envie o cardápio do jeito que você tiver. A inteligência artificial lê e deixa os produtos preenchidos. Você confere tudo antes de salvar.
        </p>

        <div className="group-box" onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); addFiles(e.clipboardData.files); } }}>
          <strong>Fotos ou PDF do cardápio</strong>
          <label className="btn" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
            Escolher fotos ou PDF
            <input type="file" accept="image/*,application/pdf" multiple hidden data-testid="import-files"
                   onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
          </label>
          <span className="muted small-up">Até {MAX_FILES} arquivos. Também dá para colar um print aqui (Ctrl+V).</span>
          {files.map((f, i) => (
            <div key={`${f.name}-${i}`} className="row small-up">
              <span>{f.type === "application/pdf" ? "PDF" : "Foto"} · {f.name}</span>
              <button className="btn sm" onClick={() => setFiles(files.filter((_, j) => j !== i))} disabled={busy}>Tirar</button>
            </div>
          ))}
        </div>

        <label className="field">Ou cole o texto do cardápio
          <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} disabled={busy}
                    placeholder={"Ex.:\nX-Salada 18,00\nX-Bacon 22,00\nRefrigerante lata 6,00"} />
        </label>
        <label className="field">Ou o link do cardápio na internet
          <input value={link} onChange={(e) => setLink(e.target.value)} disabled={busy} inputMode="url" placeholder="https://" />
        </label>

        {error && <p className="error">{error}</p>}
        <div className="row">
          <span className="muted small-up">{busy ? "Lendo o cardápio. Cardápio grande pode levar um ou dois minutos." : ""}</span>
          <button className="btn primary" onClick={read} disabled={busy}>{busy ? "Lendo…" : "Ler cardápio"}</button>
        </div>
      </Drawer>
    );
  }

  // ---------------- Passo 2: revisar e salvar ----------------
  const selected = rows.filter((r) => r.checked);
  const newCount = selected.filter((r) => r.action === "novo").length;
  const priceCount = selected.filter((r) => r.action === "preco").length;
  const pauseCount = gone.filter((g) => g.pause).length;
  const sameCount = rows.filter((r) => r.action === "igual").length;
  const shown = onlyChanged ? rows.filter((r) => r.action !== "igual") : rows;
  const categoryNames = [...new Set(shown.map((r) => r.categoryName))];

  return (
    <Drawer onClose={busy ? () => {} : onClose}>
      <div className="row">
        <h2 className="h1 fs-lg">Confira antes de salvar</h2>
        <button className="btn sm" onClick={onClose} disabled={busy}>Fechar</button>
      </div>
      <p className="muted m-0">
        Li {rows.length} {rows.length === 1 ? "produto" : "produtos"}. Corrija o que precisar e desmarque o que não quer cadastrar.
      </p>
      {simulated && (
        <div className="tip"><strong>Leitura de exemplo</strong><span>A chave da inteligência artificial ainda não foi colocada, então estes produtos são só um exemplo para você ver como funciona.</span></div>
      )}
      {doubts.length > 0 && (
        <div className="tip" data-testid="import-doubts">
          <strong>Pontos para conferir</strong>
          {doubts.map((d) => <span className="d-block" key={d}>{d}</span>)}
        </div>
      )}

      {products.length > 0 && (
        <div className="tip">
          <strong>Atualizar o cardápio</strong>
          <span>
            {rows.length - sameCount} {rows.length - sameCount === 1 ? "mudança" : "mudanças"} ({rows.filter((r) => r.action === "novo").length} novos, {rows.filter((r) => r.action === "preco").length} com preço diferente)
            {sameCount ? `, ${sameCount} iguais ao que já está no app` : ""}{gone.length ? ` e ${gone.length} que não apareceram nesta leitura` : ""}.
          </span>
          <label className="check mt-4">
            <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} /> Mostrar só o que mudou
          </label>
        </div>
      )}
      {shown.length === 0 && <p className="muted">Nada novo nem preço diferente nesta leitura.</p>}

      {categoryNames.map((category) => (
        <div key={category} className="group-box">
          <label className="field m-0">Categoria
            <input value={category} aria-label="Nome da categoria"
                   onChange={(e) => setRows(rows.map((r) => (r.categoryName === category ? { ...r, categoryName: e.target.value } : r)))} />
          </label>
          {shown.filter((r) => r.categoryName === category).map((r) => {
            const blockers = r.action === "novo" ? importBlockers(r) : [];
            // Avisos em amarelo: as dúvidas da leitura (a de preço some quando a loja preenche) e o que falta para salvar.
            const notes = r.action !== "novo" ? [] : [
              ...r.doubts.filter((d) => !(r.priceCents > 0 && d.startsWith("Não achei o preço"))),
              ...(blockers.length > 0 && !r.doubts.some((d) => d.startsWith("Não achei o preço")) ? [`Falta corrigir: ${blockers.join(", ")}.`] : []),
            ];
            return (
              <div key={r.key} data-testid="import-row" className={`import-row${r.checked || blockers.length > 0 ? "" : " off"}`}>
                <div className="import-line">
                  <input type="checkbox" checked={r.checked} aria-label={`Cadastrar ${r.name}`}
                         disabled={r.action === "igual" || blockers.length > 0}
                         onChange={(e) => patch(r.key, { checked: e.target.checked })} />
                  {r.action === "novo"
                    ? <input value={r.name} aria-label="Nome do produto" onChange={(e) => patch(r.key, { name: e.target.value })} />
                    : <strong>{r.name}</strong>}
                  <MoneyInput value={r.priceCents} label={`Preço de ${r.name}`} onChange={(v) => {
                    const priceCents = v ?? 0;
                    const next = { ...r, priceCents };
                    if (r.action === "novo") return patch(r.key, { priceCents, checked: importBlockers(next).length === 0 ? r.checked || blockers.length > 0 : false });
                    const action = priceCents === 0 || priceCents === r.existingPriceCents ? "igual" : "preco";
                    patch(r.key, { priceCents, action, checked: action === "preco" });
                  }} />
                </div>
                <div className="small-up">
                  {r.action === "novo" && <span className="tag badge-first">Novo</span>}
                  {r.action === "preco" && <span className="tag badge-launched">Já existe: preço muda de {formatBRL(r.existingPriceCents ?? 0)} para {formatBRL(r.priceCents)}</span>}
                  {r.action === "igual" && <span className="muted">Já está no cardápio com este preço. Nada muda.</span>}
                  {r.isDrink && <> <span className="tag badge-drink">Bebida</span></>}
                </div>
                {r.description && r.action === "novo" && <div className="muted small-up">{r.description}</div>}
                {r.groups.length > 0 && r.action === "novo" && <div className="muted small-up">Escolhas: {groupSummary(r)}</div>}
                {r.action === "novo" && r.priceCents === 0 && blockers.length === 0 && (
                  <div className="muted small-up">O preço vem da escolha do cliente: a partir de {formatBRL(startingPriceCents({
                    priceCents: 0,
                    groups: r.groups.map((g, gi) => ({ ...g, id: String(gi), options: g.options.map((o, oi) => ({ ...o, id: String(oi) })) })),
                  }))}.</div>
                )}
                {notes.map((d) => <div key={d} className="warn-text small-up warn-box" style={{ borderRadius: 8, padding: "6px 8px" }}>{d}</div>)}
              </div>
            );
          })}
        </div>
      ))}

      {gone.length > 0 && (
        <div className="group-box" data-testid="import-gone">
          <strong>Não apareceram nesta leitura</strong>
          <span className="muted small-up">Estão no app, mas não vieram no cardápio enviado. Se saíram do cardápio, marque para pausar (dá para voltar depois no Cardápio).</span>
          {gone.map((g) => (
            <label key={g.id} className="check">
              <input type="checkbox" checked={g.pause} onChange={(e) => setGone(gone.map((x) => (x.id === g.id ? { ...x, pause: e.target.checked } : x)))} />
              Pausar {g.name}
            </label>
          ))}
        </div>
      )}

      <label className="check">
        <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} />
        Mostrar os produtos novos no app assim que salvar
      </label>
      <p className="muted small-up m-0">
        Produto que já existe não é duplicado nem perde os complementos: só o preço é atualizado. Depois de salvar, abra cada produto novo para colocar a foto.
      </p>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button className="btn" onClick={() => { setRows(null); setError(null); }} disabled={busy}>Voltar e ler de novo</button>
        <button className="btn primary" onClick={save} disabled={busy || selected.length + pauseCount === 0} data-testid="import-save">
          {busy ? "Salvando…" : selected.length + pauseCount === 0 ? "Nada para salvar"
            : [newCount ? `Cadastrar ${newCount}` : null, priceCount ? `atualizar ${priceCount} ${priceCount === 1 ? "preço" : "preços"}` : null,
               pauseCount ? `pausar ${pauseCount}` : null].filter(Boolean).join(" e ").replace(/^[ap]/, (c) => c.toUpperCase())}
        </button>
      </div>
    </Drawer>
  );
}
