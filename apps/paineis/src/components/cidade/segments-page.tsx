"use client";

// Segmentos do app (27/12, pedido do Danilo): a cidade cria, renomeia, põe foto, ordena e esconde os segmentos
// que aparecem na faixa "O que você quer hoje?" da tela inicial do app do cliente. Quem grava é o administrador
// da cidade (a regra está no banco, em segments_write); o operador só vê.
import { useCallback, useEffect, useState } from "react";
import { Empty, HowItWorks, Loading, RowMenu, Switch } from "@/components/ui";
import { askConfirm, notify } from "@/lib/ask";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";

type Segment = { id: string; name: string; icon: string | null; position: number; active: boolean };
type StoreRef = { segment_id: string | null; extra_segment_ids: string[] | null };

const isUrl = (v: string | null) => !!v && (v.startsWith("/") || v.startsWith("http"));
const NAME_MAX = 24;

export function SegmentsPage() {
  const { city, isAdmin } = useCity();
  const [rows, setRows] = useState<Segment[] | null>(null);
  const [uses, setUses] = useState<Map<string, number>>(new Map());
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  const load = useCallback(async () => {
    const sb = getSupabase();
    const [sg, st] = await Promise.all([
      sb.from("segments").select("id, name, icon, position, active").eq("city_id", city.id).order("position").order("name"),
      sb.from("stores").select("segment_id, extra_segment_ids").eq("city_id", city.id),
    ]);
    if (sg.error) { setError("Não foi possível carregar os segmentos. Tente de novo."); return; }
    const count = new Map<string, number>();
    for (const s of (st.data ?? []) as StoreRef[]) {
      for (const id of new Set([s.segment_id, ...(s.extra_segment_ids ?? [])])) if (id) count.set(id, (count.get(id) ?? 0) + 1);
    }
    setUses(count);
    setRows((sg.data ?? []) as Segment[]);
  }, [city.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial da lista
    void load();
  }, [load]);

  /** Manda a foto para o mesmo lugar das imagens de marketing da cidade e devolve o endereço dela. */
  const upload = async (f: File): Promise<string | null> => {
    if (f.size > 2 * 1024 * 1024) { setError("A foto pode ter até 2 MB."); return null; }
    const ext = f.type === "image/png" ? "png" : f.type === "image/webp" ? "webp" : "jpg";
    const path = `${city.id}/segmento-${crypto.randomUUID()}.${ext}`;
    const sb = getSupabase();
    const { error: e } = await sb.storage.from("banners").upload(path, f, { contentType: f.type });
    if (e) { setError("Não deu para enviar a foto. Use JPG, PNG ou WEBP."); return null; }
    return sb.storage.from("banners").getPublicUrl(path).data.publicUrl;
  };

  const run = async (fn: () => Promise<string | null>, done?: string) => {
    setBusy(true);
    setError(null);
    const problem = await fn();
    setBusy(false);
    if (problem) { setError(problem); return false; }
    if (done) notify(done);
    await load();
    return true;
  };
  const dup = (code?: string) => (code === "23505" ? "Já existe um segmento com esse nome nesta cidade." : code === "23514" ? `O nome precisa ter de 2 a ${NAME_MAX} letras.` : "Não foi possível salvar. Tente de novo.");

  const add = () => run(async () => {
    const icon = file ? await upload(file) : null;
    if (file && !icon) return "Não deu para enviar a foto. Use JPG, PNG ou WEBP de até 2 MB.";
    const last = Math.max(0, ...(rows ?? []).map((r) => r.position));
    const { error: e } = await getSupabase().from("segments").insert({ city_id: city.id, name: name.trim(), icon, position: last + 1 });
    if (e) return dup(e.code);
    setName("");
    setFile(null);
    return null;
  }, "Segmento criado. Ele aparece no app quando tiver pelo menos uma loja.");

  const patch = (id: string, values: Partial<Pick<Segment, "name" | "icon" | "active">>, done?: string) => run(async () => {
    const { error: e } = await getSupabase().from("segments").update(values).eq("id", id);
    return e ? dup(e.code) : null;
  }, done);

  const changePhoto = (r: Segment, f: File) => run(async () => {
    const icon = await upload(f);
    if (!icon) return "Não deu para enviar a foto. Use JPG, PNG ou WEBP de até 2 MB.";
    const { error: e } = await getSupabase().from("segments").update({ icon }).eq("id", r.id);
    return e ? dup(e.code) : null;
  }, "Foto trocada.");

  /** Troca de lugar com o vizinho; grava a ordem inteira para não sobrar posição repetida. */
  const move = (index: number, dir: -1 | 1) => run(async () => {
    const list = [...(rows ?? [])];
    const to = index + dir;
    if (to < 0 || to >= list.length) return null;
    [list[index], list[to]] = [list[to]!, list[index]!];
    const sb = getSupabase();
    const changed = list.map((r, i) => ({ r, pos: i + 1 })).filter(({ r, pos }) => r.position !== pos);
    const res = await Promise.all(changed.map(({ r, pos }) => sb.from("segments").update({ position: pos }).eq("id", r.id)));
    return res.some((x) => x.error) ? "Não foi possível mudar a ordem. Tente de novo." : null;
  });

  const remove = async (r: Segment) => {
    if (!(await askConfirm(`Apagar o segmento "${r.name}"? Ele some do app e da lista.`, { ok: "Apagar segmento", danger: true }))) return;
    await run(async () => {
      const { error: e } = await getSupabase().from("segments").delete().eq("id", r.id);
      return e ? (e.code === "P0001" || e.code === "23503" ? "Este segmento tem lojas. Esconda o segmento ou troque o segmento das lojas antes de apagar." : "Não foi possível apagar. Tente de novo.") : null;
    }, "Segmento apagado.");
  };

  const saveName = async () => {
    if (!renaming) return;
    if (await patch(renaming.id, { name: renaming.name.trim() }, "Nome trocado.")) setRenaming(null);
  };

  if (!rows) return error ? <p className="error">{error}</p> : <Loading kind="table" />;
  const inApp = rows.filter((r) => r.active && (uses.get(r.id) ?? 0) > 0).length;

  return (
    <div className="stack">
      <HowItWorks>
        Os segmentos são as fotos redondas da faixa <strong>O que você quer hoje?</strong>, na tela inicial do app. O cliente toca num segmento e vê só as lojas dele.
        Um segmento aparece no app quando está ligado aqui e tem pelo menos uma loja. Com mais de 5, a faixa rola para o lado, na ordem desta lista.
        Para pôr uma loja num segmento, abra a loja em <strong>Lojas no app</strong>.
      </HowItWorks>

      {isAdmin ? (
        <section className="card stack" aria-label="Novo segmento">
          <h2 className="mt-0">Novo segmento</h2>
          <div className="row-left fw">
            <input className="input" placeholder="Nome. Ex.: Pastelaria" value={name} maxLength={NAME_MAX} onChange={(e) => setName(e.target.value)} aria-label="Nome do segmento" style={{ width: 240 }} />
            <label className="btn sm">
              {file ? `Foto: ${file.name.slice(0, 18)}` : "Escolher foto"}
              <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <button className="btn primary sm" disabled={busy || name.trim().length < 2} onClick={() => void add()}>Criar segmento</button>
          </div>
          <p className="muted">Use uma foto quadrada e bem iluminada do tipo de comida ou de loja. Sem foto, o app mostra um desenho de loja.</p>
        </section>
      ) : <p className="muted">Só o administrador da cidade cria e muda segmentos.</p>}

      {error ? <p className="error" role="alert">{error}</p> : null}

      <section className="card stack" aria-label="Segmentos da cidade">
        <div className="row-left" style={{ justifyContent: "space-between" }}>
          <h2 className="mt-0">Segmentos de {city.name}</h2>
          <span className="muted">{inApp} {inApp === 1 ? "aparece" : "aparecem"} no app agora</span>
        </div>
        {rows.length === 0 ? <Empty>Nenhum segmento ainda. Crie o primeiro acima.</Empty> : (
          <table className="table" data-testid="city-segments">
            <thead><tr><th>Ordem</th><th>Segmento</th><th>Lojas</th><th>No app</th><th /></tr></thead>
            <tbody>
              {rows.map((r, i) => {
                const n = uses.get(r.id) ?? 0;
                return (
                  <tr key={r.id}>
                    <td style={{ width: 96 }}>
                      {isAdmin ? (
                        <span className="row-left" style={{ flexWrap: "nowrap", gap: 4 }}>
                          <button className="btn sm" disabled={busy || i === 0} onClick={() => void move(i, -1)} aria-label={`Subir ${r.name}`}>↑</button>
                          <button className="btn sm" disabled={busy || i === rows.length - 1} onClick={() => void move(i, 1)} aria-label={`Descer ${r.name}`}>↓</button>
                        </span>
                      ) : i + 1}
                    </td>
                    <td>
                      <span className="row-left" style={{ flexWrap: "nowrap", gap: 12 }}>
                        <span className="thumb" style={{ width: 44, height: 44, borderRadius: "50%" }}>{isUrl(r.icon) ? <img src={r.icon!} alt="" /> : "sem foto"}</span>
                        {renaming?.id === r.id ? (
                          <span className="row-left" style={{ flexWrap: "nowrap" }}>
                            <input className="input" autoFocus value={renaming.name} maxLength={NAME_MAX} aria-label="Novo nome" style={{ width: 180 }}
                              onChange={(e) => setRenaming({ id: r.id, name: e.target.value })}
                              onKeyDown={(e) => { if (e.key === "Enter") void saveName(); if (e.key === "Escape") setRenaming(null); }} />
                            <button className="btn primary sm" disabled={busy || renaming.name.trim().length < 2} onClick={() => void saveName()}>Salvar</button>
                            <button className="btn sm" onClick={() => setRenaming(null)}>Cancelar</button>
                          </span>
                        ) : <strong>{r.name}</strong>}
                      </span>
                    </td>
                    <td>{n === 0 ? <span className="muted">Nenhuma loja</span> : `${n} ${n === 1 ? "loja" : "lojas"}`}</td>
                    <td>
                      {isAdmin
                        ? <Switch checked={r.active} disabled={busy} label={`${r.name} aparece no app`} text={r.active ? (n > 0 ? "Aparece" : "Ligado, sem loja") : "Escondido"} onChange={(next) => void patch(r.id, { active: next })} />
                        : r.active ? (n > 0 ? "Aparece" : "Ligado, sem loja") : "Escondido"}
                    </td>
                    <td className="num">
                      {isAdmin ? (
                        <>
                          <input id={`foto-${r.id}`} type="file" accept="image/jpeg,image/png,image/webp" hidden
                            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void changePhoto(r, f); }} />
                          <RowMenu label={`Ações de ${r.name}`} items={[
                            { label: "Trocar o nome", onClick: () => setRenaming({ id: r.id, name: r.name }) },
                            { label: isUrl(r.icon) ? "Trocar a foto" : "Pôr uma foto", onClick: () => document.getElementById(`foto-${r.id}`)?.click() },
                            { label: "Tirar a foto", onClick: () => void patch(r.id, { icon: null }, "Foto tirada."), hidden: !isUrl(r.icon) },
                            { label: "Apagar", onClick: () => void remove(r), danger: true },
                          ]} />
                        </>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
