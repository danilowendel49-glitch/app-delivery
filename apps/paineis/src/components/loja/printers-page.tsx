"use client";
import { elapsedText } from "@app/shared";

// Impressoras da loja: caixa, cozinha, bar... Cada uma recebe só o que precisa.
// O banco divide cada pedido aceito entre elas; o programa do computador ou o app do celular
// escolhe qual (ou quais) impressoras atende.
import { plural, type Database } from "@app/shared";
import { useEffect, useState } from "react";
import { Drawer } from "@/components/loja/product-editor";
import { useStore } from "@/components/loja/store-context";
import { RowMenu, StatusTag, Loading } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { askConfirm, notify } from "@/lib/ask";

type OrderType = Database["public"]["Enums"]["order_type"];
export type StorePrinter = {
  id: string; name: string; mode: "completa" | "producao"; category_ids: string[]; copies: number;
  order_types: OrderType[]; print_cancel: boolean; active: boolean; position: number; last_seen_at: string | null;
};
type Category = { id: string; name: string };

const SELECT = "id, name, mode, category_ids, copies, order_types, print_cancel, active, position, last_seen_at";
const ONLINE_MS = 3 * 60_000;

/** Impressoras da loja (para a tela e para o botão de reimprimir). */
export function useStorePrinters(storeId: string, version = 0) {
  const [rows, setRows] = useState<StorePrinter[] | null>(null);
  useEffect(() => {
    let active = true;
    getSupabase().from("store_printers").select(SELECT).eq("store_id", storeId).order("position").order("created_at")
      .then(({ data }) => { if (active) setRows((data ?? []) as StorePrinter[]); });
    return () => { active = false; };
  }, [storeId, version]);
  return rows;
}

function seenText(p: StorePrinter, now: number): { tone: "ok" | "off" | "bad" | "warn"; text: string } {
  if (!p.active) return { tone: "off", text: "Desligada" };
  if (!p.last_seen_at) return { tone: "warn", text: "Ainda não conectada" };
  const ago = now - new Date(p.last_seen_at).getTime();
  if (ago < ONLINE_MS) return { tone: "ok", text: "Conectada" };
  const min = Math.round(ago / 60_000);
  return { tone: "bad", text: min < 60 ? `Sem sinal há ${min} min` : `Sem sinal há ${elapsedText(min)}` };
}

function whatText(p: StorePrinter, cats: Category[]): string {
  if (p.mode === "completa") return "Comanda completa (com preço, pagamento e endereço)";
  if (p.category_ids.length === 0) return "Preparo de todos os itens (sem preço)";
  const names = p.category_ids.map((id) => cats.find((c) => c.id === id)?.name).filter(Boolean);
  return `Preparo de: ${names.join(", ") || "categorias apagadas"}`;
}

const typesText = (t: OrderType[]) => (t.length === 2 ? "Entrega e retirada" : t[0] === "entrega" ? "Só entrega" : "Só retirada");

export function StorePrintersPage() {
  const { store } = useStore();
  const [version, setVersion] = useState(0);
  const rows = useStorePrinters(store.id, version);
  const [cats, setCats] = useState<Category[]>([]);
  const [pending, setPending] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<Partial<StorePrinter> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => { setNow(Date.now()); setVersion((v) => v + 1); }, 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    let active = true;
    const sb = getSupabase();
    sb.from("menu_categories").select("id, name").eq("store_id", store.id).order("position")
      .then(({ data }) => { if (active) setCats(data ?? []); });
    const since = new Date(Date.now() - 12 * 3600_000).toISOString();
    sb.from("print_jobs").select("printer_id").eq("store_id", store.id).is("printed_at", null).gte("created_at", since)
      .lte("created_at", new Date(Date.now() - 60_000).toISOString())
      .then(({ data }) => {
        if (!active) return;
        const count: Record<string, number> = {};
        for (const j of data ?? []) count[j.printer_id ?? "padrao"] = (count[j.printer_id ?? "padrao"] ?? 0) + 1;
        setPending(count);
      });
    return () => { active = false; };
  }, [store.id, version]);

  const db = getSupabase();
  const change = async (p: StorePrinter, patch: Partial<StorePrinter>) => {
    const { error: e } = await db.from("store_printers").update(patch).eq("id", p.id);
    if (e) setError(e.message); else { setVersion((v) => v + 1); notify("Impressora excluída."); }
  };
  const remove = async (p: StorePrinter) => {
    if (!(await askConfirm(`Excluir a impressora “${p.name}”? Os pedidos voltam a sair nas outras.`, { ok: "Excluir", danger: true }))) return;
    const { error: e } = await db.from("store_printers").delete().eq("id", p.id);
    if (e) setError(e.message); else setVersion((v) => v + 1);
  };
  const starter = async () => {
    setError(null);
    const { error: e } = await db.from("store_printers").insert([
      { city_id: store.city_id, store_id: store.id, name: "Caixa", mode: "completa", position: 1 },
      { city_id: store.city_id, store_id: store.id, name: "Cozinha", mode: "producao", position: 2 },
    ]);
    if (e) setError(e.message); else setVersion((v) => v + 1);
  };

  const active = (rows ?? []).filter((p) => p.active);
  const kitchens = active.filter((p) => p.mode === "producao");
  const hasFull = active.some((p) => p.mode === "completa");
  // Para onde vai cada categoria (só faz sentido quando há impressora de preparo)
  const route = cats.map((c) => ({ cat: c, to: kitchens.filter((p) => p.category_ids.length === 0 || p.category_ids.includes(c.id)).map((p) => p.name) }));
  const orphan = kitchens.length > 0 ? route.filter((r) => r.to.length === 0) : [];

  return (
    <>
      <div className="row">
        <div><p className="muted">Caixa, cozinha, bar: cada impressora recebe só o que precisa</p><h1 className="h1">Impressoras</h1></div>
        <button className="btn primary" onClick={() => setEditing({ mode: "producao", category_ids: [], copies: 1, order_types: ["entrega", "retirada"], print_cancel: true, active: true, position: (rows?.length ?? 0) + 1 })}>Nova impressora</button>
      </div>
      {error ? <p className="error">{error}</p> : null}

      {!rows ? <Loading kind="table" /> : rows.length === 0 ? (
        <section className="card stack">
          <h2>A loja usa uma impressora só</h2>
          <p>Hoje cada pedido aceito sai inteiro na impressora que estiver ligada. Se a loja tem mais de uma (por exemplo, uma no caixa e outra na cozinha), cadastre cada uma aqui e escolha o que sai em cada.</p>
          <p>A comanda da cozinha sai sem preço, com letra grande e só com os itens dela. O caixa continua com a comanda completa.</p>
          {pending.padrao ? <p className="error">{plural(pending.padrao, "pedido esperando", "pedidos esperando")} para imprimir há mais de 1 minuto.</p> : null}
          {pending.padrao ? (
            <ol className="small-up print-help">
              <li>No computador do caixa, abra o programa de impressão da [MARCA] e veja se aparece “Ligado”.</li>
              <li>Ou, no celular da loja, abra o app empresarial e ligue a impressora em Loja &gt; Impressora.</li>
              <li>Confira se a impressora está ligada na tomada e com papel.</li>
            </ol>
          ) : null}
          <div className="row-left"><button className="btn primary" onClick={starter}>Começar com Caixa + Cozinha</button></div>
        </section>
      ) : (
        <table className="table">
          <thead><tr><th>Impressora</th><th>O que imprime</th><th>Pedidos</th><th>Vias</th><th>Situação</th><th /></tr></thead>
          <tbody>
            {rows.map((p) => {
              const s = seenText(p, now);
              return (
                <tr key={p.id}>
                  <td><strong>{p.name}</strong></td>
                  <td className="muted">{whatText(p, cats)}{p.print_cancel ? null : " · sem aviso de cancelado"}</td>
                  <td>{typesText(p.order_types)}</td>
                  <td>{p.copies}</td>
                  <td>
                    <StatusTag tone={s.tone}>{s.text}</StatusTag>
                    {pending[p.id] ? <div className="error small">{plural(pending[p.id]!, "pedido parado", "pedidos parados")}</div> : null}
                  </td>
                  <td className="num">
                    <button className="btn sm" onClick={() => setEditing(p)}>Editar</button>{" "}
                    <RowMenu label={p.name} items={[
                      { label: p.active ? "Desligar" : "Ligar", onClick: () => void change(p, { active: !p.active }) },
                      { label: "Excluir", danger: true, onClick: () => void remove(p) },
                    ]} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {rows && rows.length > 0 ? (
        <div className="two-col mt-16">
          <section className="card stack">
            <h2>Para onde vai cada categoria</h2>
            {kitchens.length === 0 ? <p>Sem impressora de preparo ligada: o pedido sai inteiro {hasFull ? "no caixa" : "na impressora de sempre"}.</p> : (
              <ul className="stack-sm" style={{ listStyle: "none", padding: 0, margin: 0 }}>
                {route.map((r) => (
                  <li key={r.cat.id} className="row"><span>{r.cat.name}</span>
                    {r.to.length ? <strong>{r.to.join(" e ")}</strong> : <StatusTag tone="warn">{hasFull ? "só no caixa" : "não sai no preparo"}</StatusTag>}
                  </li>
                ))}
              </ul>
            )}
            {orphan.length > 0 && !hasFull ? <p className="error">Os itens de {orphan.map((r) => r.cat.name).join(", ")} não saem em nenhuma impressora. Escolha essas categorias em uma delas ou crie uma comanda completa.</p> : null}
            {active.length === 0 ? <p className="error">Todas desligadas: os pedidos voltam a sair inteiros na impressora de sempre.</p> : null}
          </section>
          <section className="card stack">
            <h2>Como ligar cada impressora</h2>
            <p><strong>No computador:</strong> abra o programa “Impressora de pedidos”, toque em “Trocar impressora” e marque, para cada impressora desta lista, qual impressora do Windows (ou IP da rede) ela usa. Um mesmo computador pode atender várias.</p>
            <p><strong>No celular:</strong> no app [MARCA] Empresarial, vá em Conta › Impressora e escolha qual impressora desta lista o celular atende.</p>
            <p>Se o pedido for cancelado depois de aceito, a cozinha recebe um papel “CANCELADO · NÃO PREPARAR”.</p>
          </section>
        </div>
      ) : null}

      {editing ? (
        <Drawer onClose={() => setEditing(null)}>
          <PrinterForm item={editing} cats={cats} onClose={() => setEditing(null)} onDone={() => { setEditing(null); setVersion((v) => v + 1); }} />
        </Drawer>
      ) : null}
    </>
  );
}

function PrinterForm({ item, cats, onDone, onClose }: { item: Partial<StorePrinter>; cats: Category[]; onDone: () => void; onClose: () => void }) {
  const { store } = useStore();
  const [p, setP] = useState(item);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const types = p.order_types ?? ["entrega", "retirada"];
  const chosen = p.category_ids ?? [];

  const toggleType = (t: OrderType) => {
    const next = types.includes(t) ? types.filter((x) => x !== t) : [...types, t];
    if (next.length) setP({ ...p, order_types: next });
  };
  const toggleCat = (id: string) => setP({ ...p, category_ids: chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id] });

  const save = async () => {
    const name = (p.name ?? "").trim();
    if (!name) return setError("Dê um nome, por exemplo Cozinha, Bar ou Caixa.");
    setBusy(true);
    setError(null);
    const row = {
      city_id: store.city_id, store_id: store.id, name, mode: p.mode ?? "producao", category_ids: p.mode === "completa" ? [] : chosen,
      copies: p.copies ?? 1, order_types: types, print_cancel: p.print_cancel ?? true, active: p.active ?? true, position: p.position ?? 0,
    };
    const db = getSupabase();
    const { error: e } = p.id ? await db.from("store_printers").update(row).eq("id", p.id) : await db.from("store_printers").insert(row);
    setBusy(false);
    if (e) return setError(e.code === "23505" ? "Já existe uma impressora com esse nome nesta loja." : e.message);
    onDone();
  };

  return (
    <>
      <div className="row"><h2 className="h1">{p.id ? "Editar impressora" : "Nova impressora"}</h2><button className="btn sm" onClick={onClose}>Fechar</button></div>
      <label className="field">Nome<input value={p.name ?? ""} maxLength={40} placeholder="Ex.: Cozinha, Bar, Chapa, Caixa" onChange={(e) => setP({ ...p, name: e.target.value })} /></label>

      <div className="field">O que sai nesta impressora
        <div className="seg">
          <button type="button" className={p.mode !== "completa" ? "on" : ""} onClick={() => setP({ ...p, mode: "producao" })}>Só o preparo</button>
          <button type="button" className={p.mode === "completa" ? "on" : ""} onClick={() => setP({ ...p, mode: "completa" })}>Comanda completa</button>
        </div>
        <span className="muted">{p.mode === "completa"
          ? "O pedido inteiro, com preço, pagamento, troco e endereço. Bom para o caixa e para quem cuida do app."
          : "Só os itens para preparar, com letra grande, sem preço e sem endereço. Bom para cozinha, bar e chapa."}</span>
      </div>

      {p.mode !== "completa" ? (
        <div className="field">Categorias do cardápio
          <span className="muted">Marque as que esta impressora prepara. Sem nenhuma marcada, ela recebe todos os itens.</span>
          {cats.length === 0 ? <span className="muted">O cardápio ainda não tem categorias.</span> : null}
          {cats.map((c) => (
            <label key={c.id} className="check"><input type="checkbox" checked={chosen.includes(c.id)} onChange={() => toggleCat(c.id)} />{c.name}</label>
          ))}
        </div>
      ) : null}

      <div className="field">Quais pedidos
        <label className="check"><input type="checkbox" checked={types.includes("entrega")} onChange={() => toggleType("entrega")} />Entrega</label>
        <label className="check"><input type="checkbox" checked={types.includes("retirada")} onChange={() => toggleType("retirada")} />Retirada no balcão</label>
      </div>

      <div className="fields-2">
        <label className="field">Vias de cada pedido
          <select value={p.copies ?? 1} onChange={(e) => setP({ ...p, copies: Number(e.target.value) })}>
            <option value={1}>1 via</option><option value={2}>2 vias</option><option value={3}>3 vias</option>
          </select>
        </label>
        <div />
      </div>
      <label className="check"><input type="checkbox" checked={p.print_cancel ?? true} onChange={(e) => setP({ ...p, print_cancel: e.target.checked })} />Imprimir “CANCELADO” se o pedido for cancelado depois de aceito</label>
      <label className="check"><input type="checkbox" checked={p.active ?? true} onChange={(e) => setP({ ...p, active: e.target.checked })} />Impressora ligada</label>

      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" disabled={busy} onClick={save}>{busy ? "Salvando…" : "Salvar"}</button>
    </>
  );
}
