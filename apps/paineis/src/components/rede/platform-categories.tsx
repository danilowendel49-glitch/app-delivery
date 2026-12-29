"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { askConfirm, notify } from "@/lib/ask";

type Row = { id: string; segment: string; name: string; position: number; active: boolean };

/** Categorias da plataforma: a lista que cada loja vê como sugestão, por segmento. */
export function PlatformCategories() {
  const db = getSupabase();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [segments, setSegments] = useState<string[]>([]);
  const [segment, setSegment] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [c, s] = await Promise.all([
      db.from("platform_categories").select("id, segment, name, position, active").order("segment").order("position"),
      db.from("segments").select("name"),
    ]);
    setRows(c.data ?? []);
    const names = [...new Set([...(s.data ?? []).map((x) => x.name), ...(c.data ?? []).map((x) => x.segment)])].sort((a, b) => a.localeCompare(b, "pt-BR"));
    setSegments(names);
    setSegment((cur) => cur || names[0] || "");
  }, [db]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial da lista
    void load();
  }, [load]);

  async function add() {
    setError(null);
    const list = (rows ?? []).filter((r) => r.segment === segment);
    const { error: e } = await db.from("platform_categories").insert({ segment, name: name.trim(), position: list.length + 1 });
    if (e) return setError(e.code === "23505" ? "Essa categoria já está na lista deste segmento." : "Não foi possível salvar. Tente de novo.");
    setName("");
    notify("Categoria adicionada.");
    void load();
  }
  async function toggle(r: Row) {
    setError(null);
    const { error: e } = await db.from("platform_categories").update({ active: !r.active }).eq("id", r.id);
    if (e) return setError("Não foi possível mudar. Tente de novo.");
    void load();
  }
  async function remove(r: Row) {
    if (!(await askConfirm(`Tirar "${r.name}" da lista? As lojas que já usam continuam com a categoria delas.`, { ok: "Tirar da lista", danger: true }))) return;
    const { error: e } = await db.from("platform_categories").delete().eq("id", r.id);
    if (e) return setError("Não foi possível tirar. Tente de novo.");
    notify("Categoria tirada da lista.");
    void load();
  }

  const list = (rows ?? []).filter((r) => r.segment === segment);
  return (
    <section className="card stack" aria-label="Categorias da plataforma">
      <h2 className="mt-0">Categorias de produto por segmento</h2>
      <p className="muted">A loja vê esta lista como sugestão quando cria uma categoria no cardápio. Ela ainda pode criar a própria.</p>
      <div className="row-left fw">
        <select className="input" value={segment} onChange={(e) => setSegment(e.target.value)} aria-label="Segmento" style={{ width: 200 }}>
          {segments.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <input className="input" placeholder="Nova categoria. Ex.: Pastéis" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} aria-label="Nome da categoria" style={{ width: 260 }} />
        <button className="btn primary sm" disabled={!segment || name.trim().length < 2} onClick={add}>Adicionar</button>
      </div>
      {error ? <p className="error">{error}</p> : null}
      <table className="table" data-testid="platform-categories">
        <thead><tr><th>Categoria</th><th>Situação</th><th /></tr></thead>
        <tbody>
          {rows && list.length === 0 ? <tr><td colSpan={3} className="muted td-empty">Nenhuma categoria neste segmento ainda.</td></tr> : null}
          {list.map((r) => (
            <tr key={r.id}><td>{r.name}</td><td>{r.active ? "Aparece para as lojas" : "Escondida"}</td>
              <td className="num">
                <button className="btn sm" onClick={() => toggle(r)}>{r.active ? "Esconder" : "Mostrar"}</button>{" "}
                <button className="btn sm danger" onClick={() => remove(r)}>Tirar</button>
              </td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
