"use client";

import { Loading } from "@/components/ui";
import { CITY_SCREENS, DESK_POSTS, DESK_POST_LABEL, cityScreensText, type DeskPost, type DutyData } from "@app/shared";
import { useCallback, useEffect, useState } from "react";
import { useCity } from "@/components/cidade/city-context";
import { getSupabase } from "@/lib/supabase";
import { askConfirm } from "@/lib/ask";

type Member = { role_id: string; name: string | null; phone_end: string; role: "cidade_admin" | "cidade_operador"; screens: string[]; me: boolean };
type Invite = { id: string; name: string | null; phone_end: string; screens: string[] };
type Team = { members: Member[]; invites: Invite[] };

/** Marcar telas: nada marcado em "só algumas" ainda deixa Central e Pedidos. */
function ScreenPicker({ all, onAll, value, onChange }: { all: boolean; onAll: (v: boolean) => void; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="stack-sm">
      <label className="check"><input type="radio" checked={all} onChange={() => onAll(true)} />Todas as telas (operador)</label>
      <label className="check"><input type="radio" checked={!all} onChange={() => onAll(false)} />Só algumas telas (subgerente)</label>
      {!all ? (
        <div className="row-left fw gap-4" role="group" aria-label="Telas liberadas">
          <span className="tag">Central</span><span className="tag">Pedidos</span>
          {CITY_SCREENS.map((s) => {
            const on = value.includes(s.key);
            return (
              <button key={s.key} type="button" className={`btn sm${on ? " primary" : ""}`} aria-pressed={on}
                      onClick={() => onChange(on ? value.filter((k) => k !== s.key) : [...value, s.key])}>{s.label}</button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/** Equipe da cidade: o franqueado coloca pessoas pelo telefone e escolhe as telas de cada uma. */
export function TeamPage() {
  const { city, isAdmin } = useCity();
  const [team, setTeam] = useState<Team | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [all, setAll] = useState(true);
  const [screens, setScreens] = useState<string[]>([]);
  const [editing, setEditing] = useState<{ id: string; all: boolean; screens: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [desk, setDesk] = useState<DutyData | null>(null);

  const load = useCallback(async () => {
    const { data, error: e } = await getSupabase().rpc("city_team", { city: city.id });
    if (e) return setError(e.message);
    setTeam(data as unknown as Team);
    const { data: d } = await getSupabase().rpc("city_desk", { city: city.id });
    if (d) setDesk(d as unknown as DutyData);
  }, [city.id]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial da equipe
    if (isAdmin) void load();
  }, [isAdmin, load]);

  if (!isAdmin) return <><h1 className="h1">Equipe</h1><p className="muted">Só o franqueado da cidade cuida da equipe.</p></>;
  if (!team) return error ? <p className="error">{error}</p> : <Loading kind="page" />;

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null; data?: unknown }>, done: string | ((data: unknown) => string)) => {
    setBusy(true);
    setError(null);
    setMsg(null);
    const { error: e, data } = await fn();
    setBusy(false);
    if (e) return setError(e.message);
    setMsg(typeof done === "function" ? done(data) : done);
    await load();
  };

  const add = () => run(
    () => getSupabase().rpc("city_add_operator", { city: city.id, phone, person_name: name.trim() || undefined, screens: all ? [] : ["central", ...screens] }),
    (r) => {
      setPhone(""); setName(""); setAll(true); setScreens([]);
      return r === "convite" ? "Convite guardado. A pessoa ganha o acesso quando entrar no app com esse telefone." : "Pessoa colocada na equipe.";
    });

  return (
    <>
      <h1 className="h1">Equipe de {city.name}</h1>
      <p className="muted">Quem trabalha no painel da cidade. Central e Pedidos são de todos. As outras telas você libera por pessoa.</p>
      {error ? <p className="error">{error}</p> : null}
      {msg ? <p className="muted" role="status">{msg}</p> : null}

      <section className="card stack" aria-label="Pessoas da equipe">
        <table className="table" data-testid="team-table">
          <thead><tr><th>Pessoa</th><th>Papel</th><th>Telas</th><th /></tr></thead>
          <tbody>
            {team.members.map((m) => (
              <tr key={m.role_id}>
                <td><strong>{m.name ?? "Sem nome"}</strong>{m.me ? " (você)" : ""}<div className="muted small-up">telefone final {m.phone_end}</div></td>
                <td>{m.role === "cidade_admin" ? "Franqueado" : m.screens.length ? "Subgerente" : "Operador"}</td>
                <td>{m.role === "cidade_admin" ? "Todas as telas e as configurações" : cityScreensText(m.screens)}</td>
                <td className="num">
                  {m.role === "cidade_operador" ? (
                    <>
                      <button className="btn sm" disabled={busy} onClick={() => setEditing({ id: m.role_id, all: m.screens.length === 0, screens: m.screens.filter((s) => s !== "central") })}>Mudar telas</button>{" "}
                      <button className="btn sm danger" disabled={busy} onClick={async () => {
                        if (await askConfirm(`Tirar ${m.name ?? "esta pessoa"} da equipe? Ela perde o acesso ao painel da cidade na hora.`, { ok: "Tirar da equipe", danger: true })) void run(() => getSupabase().rpc("city_remove_operator", { role_id: m.role_id }), "Pessoa tirada da equipe.");
                      }}>Tirar</button>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
            {team.invites.map((i) => (
              <tr key={i.id}>
                <td><strong>{i.name ?? "Sem nome"}</strong><div className="muted small-up">telefone final {i.phone_end} · esperando entrar no app</div></td>
                <td>{i.screens.length ? "Subgerente" : "Operador"}</td>
                <td>{cityScreensText(i.screens)}</td>
                <td className="num"><button className="btn sm danger" disabled={busy} onClick={() => run(() => getSupabase().rpc("city_cancel_operator_invite", { invite: i.id }), "Convite cancelado.")}>Cancelar convite</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {editing ? (
          <div className="group-box" data-testid="team-edit">
            <strong>Telas de {team.members.find((m) => m.role_id === editing.id)?.name ?? "pessoa"}</strong>
            <ScreenPicker all={editing.all} onAll={(v) => setEditing({ ...editing, all: v })} value={editing.screens} onChange={(v) => setEditing({ ...editing, screens: v })} />
            <div className="row-left">
              <button className="btn primary sm" disabled={busy} onClick={async () => {
                await run(() => getSupabase().rpc("city_set_operator_screens", { role_id: editing.id, screens: editing.all ? [] : ["central", ...editing.screens] }), "Telas salvas. Vale na próxima vez que a pessoa abrir o painel.");
                setEditing(null);
              }}>Salvar telas</button>
              <button className="btn sm" onClick={() => setEditing(null)}>Cancelar</button>
            </div>
          </div>
        ) : null}
      </section>

      {desk && desk.people.length ? (
        <section className="card stack" aria-label="Postos na Central">
          <h2 className="mt-0">Quem cuida de quê na Central</h2>
          <p className="muted small-up m-0">
            Escolha o posto de cada pessoa. Quando ela entra no plantão, a fila da Central já abre na aba do posto dela, e a Central
            avisa em vermelho se um serviço ligado ficar sem ninguém no plantão. Todos continuam vendo tudo.
          </p>
          <div className="table-wrap">
            <table className="table" data-testid="desk-table">
              <thead><tr><th>Pessoa</th><th>Posto</th><th>Agora</th></tr></thead>
              <tbody>
                {desk.people.map((p) => (
                  <tr key={p.profile_id}>
                    <td><strong>{p.name ?? "Sem nome"}</strong>{p.me ? " (você)" : ""}</td>
                    <td>
                      <select className="input" style={{ width: 170 }} value={p.post} disabled={busy} aria-label={`Posto de ${p.name ?? "pessoa"}`}
                        onChange={(e) => void run(() => getSupabase().rpc("city_desk_set_post", { city: city.id, person: p.profile_id, post: e.target.value as DeskPost }),
                          `Posto salvo: ${DESK_POST_LABEL[e.target.value as DeskPost]}.`)}>
                        {DESK_POSTS.map((k) => <option key={k} value={k}>{DESK_POST_LABEL[k]}</option>)}
                      </select>
                    </td>
                    <td>{p.on_duty ? <span className="tag ok">No plantão</span> : <span className="muted">Fora do plantão</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="card stack" aria-label="Colocar pessoa na equipe">
        <h2 className="mt-0">Colocar pessoa na equipe</h2>
        <div className="row-left fw">
          <input className="input" inputMode="tel" placeholder="Telefone com DDD" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Telefone da pessoa" style={{ width: 200 }} />
          <input className="input" placeholder="Nome (opcional)" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label="Nome da pessoa" style={{ width: 240 }} />
        </div>
        <ScreenPicker all={all} onAll={setAll} value={screens} onChange={setScreens} />
        <div><button className="btn primary" disabled={busy || phone.replace(/\D/g, "").length < 10} onClick={add}>Colocar na equipe</button></div>
        <p className="muted small-up m-0">
          A pessoa entra no painel com o próprio telefone. Mudar taxas, cupons, repasses e a equipe continua sendo só do franqueado.
        </p>
      </section>
    </>
  );
}
