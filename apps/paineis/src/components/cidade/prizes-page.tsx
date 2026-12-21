"use client";

// Roleta e pedido premiado. A roleta dá cupom a quem gira (1 giro por pedido entregue) e a cidade escolhe quando ela
// fica aberta, os prêmios e a chance de cada um. No pedido premiado, cada pedido entregue no período vale um número
// e o sistema sorteia sozinho no fim. Só o franqueado altera; o operador acompanha.
import { useEffect, useState } from "react";
import {
  RAFFLE_DRAW_STATUS, RAFFLE_STATUS, WHEEL_MAX_SLICES, WHEEL_PRIZE_KIND, formatBp, wheelChancesBp, wheelPrizeText,
  type RaffleDrawStatus, type RaffleStatus, type WheelPrizeKind,
} from "@app/shared";
import { getSupabase } from "@/lib/supabase";
import { brl, useCity } from "./city-context";

type Prize = {
  id: string; label: string; kind: WheelPrizeKind; value: number; weight: number; min_order_cents: number;
  max_discount_cents: number | null; active: boolean; won: number;
};
type Draw = {
  id: string; position: number; number: number; customer_name: string | null; order_number: number; status: RaffleDrawStatus;
  drawn_at: string; claim_until: string; tickets_count: number;
};
type Raffle = {
  id: string; title: string; prize: string; starts_at: string; ends_at: string; draw_at: string; min_order_cents: number;
  claim_days: number; status: RaffleStatus; drawn_at: string | null; tickets: number; participants: number; draws: Draw[];
};
type Data = {
  is_admin: boolean;
  wheel: { active: boolean; open: boolean; starts_at: string | null; ends_at: string | null; min_order_cents: number; prize_valid_days: number };
  prizes: Prize[];
  wheel_stats: { earned: number; spun: number; coupons: number; coupons_used: number; discount_cents: number };
  raffles: Raffle[];
};
type Tab = "roleta" | "sorteios";
type Rpc = "city_save_wheel";

const toCents = (s: string) => {
  const n = Number(s.replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const fromCents = (c: number | undefined | null) => (c ? (c / 100).toFixed(2).replace(".", ",") : "");
const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function PrizesPage() {
  const { city } = useCity();
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<Tab>("roleta");
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [wheelSaved, setWheelSaved] = useState(false);
  const [editing, setEditing] = useState<{ kind: "fatia"; item: Partial<Prize> } | { kind: "sorteio"; item: Partial<Raffle> } | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_prizes", { city: city.id }).then(({ data: d, error: err }) => {
      if (!active) return;
      if (err) setError(err.message);
      else setData(d as unknown as Data);
    });
    return () => { active = false; };
  }, [city.id, version]);

  if (!data) return error ? <p className="error">{error}</p> : <p className="muted">Carregando…</p>;
  const reload = () => setVersion((v) => v + 1);
  const admin = data.is_admin;
  const running = data.raffles.filter((r) => r.status === "ativo").length;
  const waiting = data.raffles.filter((r) => r.status === "sorteado").length;

  return (
    <div className="mkt">
      <div className="row">
        <div>
          <p className="muted">{city.name} · brincadeiras para o cliente pedir mais</p>
          <h1 className="h1">Roleta e sorteios</h1>
        </div>
        {admin ? (
          <button className="btn primary" disabled={tab === "roleta" && data.prizes.length >= WHEEL_MAX_SLICES}
            onClick={() => setEditing(tab === "roleta" ? { kind: "fatia", item: { kind: "frete_gratis", weight: 1, active: true } } : { kind: "sorteio", item: {} })}>
            {tab === "roleta" ? "Nova fatia da roleta" : "Novo sorteio"}
          </button>
        ) : null}
      </div>

      <div className="tip">
        <strong>Antes de ligar para os clientes</strong>
        <span>Promoção com sorteio ou prêmio pode precisar de autorização do governo. Confirme com o contador ou o advogado. Tudo aqui começa desligado.</span>
      </div>

      <div className="kpis">
        <div className="card kpi"><p>Roleta</p><strong>{data.wheel.open ? "Aberta" : data.wheel.active ? "Ligada, fora do período" : "Desligada"}</strong>
          <p>{plural(data.prizes.filter((p) => p.active).length, "fatia ativa", "fatias ativas")}</p></div>
        <div className="card kpi"><p>Giros em 30 dias</p><strong>{data.wheel_stats.spun} de {data.wheel_stats.earned}</strong>
          <p>{plural(data.wheel_stats.coupons, "cupom saiu", "cupons saíram")} na roleta</p></div>
        <div className="card kpi"><p>Custo da roleta (30 dias)</p><strong>{brl(data.wheel_stats.discount_cents)}</strong>
          <p>{plural(data.wheel_stats.coupons_used, "cupom usado", "cupons usados")} em pedidos</p></div>
        <div className="card kpi"><p>Pedido premiado</p><strong>{plural(running, "sorteio ativo", "sorteios ativos")}</strong>
          <p>{waiting ? `${plural(waiting, "prêmio", "prêmios")} para entregar` : "nenhum prêmio pendente"}</p></div>
      </div>

      <div className="seg" style={{ justifySelf: "start" }}>
        <button className={tab === "roleta" ? "on" : ""} onClick={() => setTab("roleta")}>Roleta ({data.prizes.length})</button>
        <button className={tab === "sorteios" ? "on" : ""} onClick={() => setTab("sorteios")}>Pedido premiado ({data.raffles.length})</button>
      </div>
      {!admin ? <p className="muted small-up">Só o franqueado cria e altera. Você pode acompanhar os resultados.</p> : null}

      {tab === "roleta"
        ? <WheelTab key={String(data.wheel.active)} data={data} admin={admin} onChange={reload} saved={wheelSaved} setSaved={setWheelSaved} onEdit={(p) => setEditing({ kind: "fatia", item: p })} />
        : <RafflesTab raffles={data.raffles} admin={admin} onChange={reload} onEdit={(r) => setEditing({ kind: "sorteio", item: r })} />}

      {editing ? (
        <div className="drawer-bg" onClick={() => setEditing(null)}>
          <aside className="drawer" onClick={(e) => e.stopPropagation()}>
            {editing.kind === "fatia"
              ? <PrizeForm item={editing.item} onDone={() => { setEditing(null); reload(); }} onClose={() => setEditing(null)} />
              : <RaffleForm item={editing.item} onDone={() => { setEditing(null); reload(); }} onClose={() => setEditing(null)} />}
          </aside>
        </div>
      ) : null}
    </div>
  );
}

function useSave(rpc: string, onDone: () => void) {
  const { city } = useCity();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (payload: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const { error: err } = await getSupabase().rpc(rpc as Rpc, { city: city.id, data: payload as never });
    setBusy(false);
    if (err) setError(err.message);
    else onDone();
  };
  return { save, busy, error };
}

// ---------------------------------------------------------------------------
// Roleta
// ---------------------------------------------------------------------------
function WheelTab({ data, admin, onChange, onEdit, saved, setSaved }: {
  data: Data; admin: boolean; onChange: () => void; onEdit: (p: Prize) => void; saved: boolean; setSaved: (v: boolean) => void;
}) {
  const w = data.wheel;
  const { save, busy, error } = useSave("city_save_wheel", () => { setSaved(true); onChange(); });
  const [active, setActive] = useState(w.active);
  const [from, setFrom] = useState(toLocalInput(w.starts_at));
  const [to, setTo] = useState(toLocalInput(w.ends_at));
  const [minOrder, setMinOrder] = useState(fromCents(w.min_order_cents));
  const [days, setDays] = useState(String(w.prize_valid_days));
  const [removeError, setRemoveError] = useState<string | null>(null);
  const chances = wheelChancesBp(data.prizes);

  const remove = async (p: Prize) => {
    setRemoveError(null);
    const { error: err } = await getSupabase().rpc("city_remove_wheel_prize", { prize: p.id });
    if (err) setRemoveError(err.message);
    else onChange();
  };

  return (
    <>
      <section className="card form-card">
        <h2 className="h2">Quando a roleta fica aberta</h2>
        <p className="muted small-up">Com a roleta aberta, cada pedido do app entregue dá 1 giro ao cliente. Fora do período ela some do app e ninguém ganha giro.</p>
        <label className="check"><input type="checkbox" checked={active} disabled={!admin} onChange={(e) => { setActive(e.target.checked); setSaved(false); }} /> Roleta ligada</label>
        <div className="fields-2">
          <label className="field">Abre em<input type="datetime-local" value={from} disabled={!admin} onChange={(e) => { setFrom(e.target.value); setSaved(false); }} aria-label="Roleta abre em" /></label>
          <label className="field">Fecha em<input type="datetime-local" value={to} disabled={!admin} onChange={(e) => { setTo(e.target.value); setSaved(false); }} aria-label="Roleta fecha em" /></label>
        </div>
        <p className="muted small-up">Deixe as duas datas em branco para a roleta ficar aberta enquanto estiver ligada.</p>
        <div className="fields-2">
          <label className="field">Pedido mínimo para ganhar o giro (R$)<input value={minOrder} inputMode="decimal" disabled={!admin} placeholder="sem mínimo"
            onChange={(e) => { setMinOrder(e.target.value); setSaved(false); }} aria-label="Pedido mínimo para ganhar o giro" /></label>
          <label className="field">Validade do prêmio (dias)<input value={days} inputMode="numeric" disabled={!admin}
            onChange={(e) => { setDays(e.target.value.replace(/\D/g, "")); setSaved(false); }} aria-label="Validade do prêmio em dias" /></label>
        </div>
        {error ? <p className="error">{error}</p> : null}
        {saved ? <p className="muted small-up" role="status">Roleta salva.</p> : null}
        {admin ? (
          <button className="btn primary" disabled={busy} style={{ justifySelf: "start" }}
            onClick={() => save({ active, starts_at: fromLocalInput(from), ends_at: fromLocalInput(to), min_order_cents: toCents(minOrder), prize_valid_days: Number(days) || 7 })}>
            {busy ? "Salvando…" : "Salvar roleta"}
          </button>
        ) : null}
      </section>

      <section className="card">
        <h2 className="h2">Fatias da roleta</h2>
        <p className="muted small-up">O prêmio vira um cupom só do cliente, pago pela operação. A chance sai do peso: uma fatia de peso 3 sai três vezes mais que uma de peso 1.</p>
        {removeError ? <p className="error">{removeError}</p> : null}
        <table className="table">
          <thead><tr><th>Fatia</th><th>Prêmio</th><th>Peso</th><th>Chance</th><th>Para usar</th><th>Já saiu</th><th /></tr></thead>
          <tbody>
            {data.prizes.length === 0 ? <tr><td colSpan={7} className="muted">Nenhuma fatia ainda. Cadastre os prêmios antes de ligar a roleta.</td></tr> : null}
            {data.prizes.map((p) => (
              <tr key={p.id} className={p.active ? "" : "faded"}>
                <td><strong>{p.label}</strong>{!p.active ? <div><span className="tag pay-due">Pausada</span></div> : null}</td>
                <td>{wheelPrizeText(p.kind, p.value)}{p.kind === "percentual" && p.max_discount_cents ? <div className="muted small-up">até {brl(p.max_discount_cents)}</div> : null}</td>
                <td>{p.weight}</td>
                <td>{formatBp(chances[p.id] ?? 0)}</td>
                <td className="small-up">{p.kind === "nada" ? <span className="muted">não se aplica</span> : p.min_order_cents ? `pedido a partir de ${brl(p.min_order_cents)}` : "qualquer pedido"}</td>
                <td>{p.won}</td>
                <td>{admin ? (
                  <div className="actions">
                    <button className="btn sm" onClick={() => onEdit(p)}>Editar</button>
                    <button className="btn sm" onClick={() => remove(p)} aria-label={`Remover a fatia ${p.label}`}>Remover</button>
                  </div>
                ) : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

function FormHead({ title, onClose }: { title: string; onClose: () => void }) {
  return <div className="row"><h2 className="h1">{title}</h2><button className="btn sm" onClick={onClose}>Fechar</button></div>;
}

function PrizeForm({ item, onDone, onClose }: { item: Partial<Prize>; onDone: () => void; onClose: () => void }) {
  const { save, busy, error } = useSave("city_save_wheel_prize", onDone);
  const [label, setLabel] = useState(item.label ?? "");
  const [kind, setKind] = useState<WheelPrizeKind>(item.kind ?? "frete_gratis");
  const [value, setValue] = useState(item.kind === "percentual" ? String((item.value ?? 0) / 100).replace(".", ",") : fromCents(item.value));
  const [weight, setWeight] = useState(String(item.weight ?? 1));
  const [minOrder, setMinOrder] = useState(fromCents(item.min_order_cents));
  const [maxDiscount, setMaxDiscount] = useState(fromCents(item.max_discount_cents));
  const [active, setActive] = useState(item.active ?? true);

  const submit = () => save({
    id: item.id ?? null, label, kind, weight: Number(weight) || 0, active,
    value: kind === "percentual" ? Math.round(Number(value.replace(",", ".")) * 100) || 0 : kind === "valor" ? toCents(value) : 0,
    min_order_cents: kind === "nada" ? 0 : toCents(minOrder),
    max_discount_cents: kind === "percentual" && maxDiscount ? toCents(maxDiscount) : null,
  });

  return (
    <div className="card form-card">
      <FormHead title={item.id ? "Editar fatia" : "Nova fatia da roleta"} onClose={onClose} />
      <label className="field">Nome que aparece na roleta<input value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} placeholder="Entrega grátis" /></label>
      <div className="fields-2">
        <label className="field">Prêmio
          <select value={kind} onChange={(e) => setKind(e.target.value as WheelPrizeKind)}>
            {Object.entries(WHEEL_PRIZE_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        {kind === "valor" ? <label className="field">Desconto (R$)<input value={value} inputMode="decimal" onChange={(e) => setValue(e.target.value)} placeholder="5,00" /></label> : null}
        {kind === "percentual" ? <label className="field">Desconto (%)<input value={value} inputMode="decimal" onChange={(e) => setValue(e.target.value)} placeholder="10" /></label> : null}
        {kind === "frete_gratis" ? <p className="muted small-up" style={{ alignSelf: "end" }}>O cliente não paga a entrega no próximo pedido.</p> : null}
        {kind === "nada" ? <p className="muted small-up" style={{ alignSelf: "end" }}>Quem cair aqui não ganha nada.</p> : null}
      </div>
      <label className="field">Peso (de 1 a 1000)<input value={weight} inputMode="numeric" onChange={(e) => setWeight(e.target.value.replace(/\D/g, ""))} aria-label="Peso da fatia" /></label>
      <p className="muted small-up">Quanto maior o peso, mais vezes a fatia sai. A chance em % aparece na lista depois de salvar.</p>
      {kind !== "nada" ? (
        <div className="fields-2">
          <label className="field">Pedido mínimo para usar (R$)<input value={minOrder} inputMode="decimal" onChange={(e) => setMinOrder(e.target.value)} placeholder="sem mínimo" /></label>
          {kind === "percentual"
            ? <label className="field">Desconto máximo (R$)<input value={maxDiscount} inputMode="decimal" onChange={(e) => setMaxDiscount(e.target.value)} placeholder="sem teto" /></label>
            : <span />}
        </div>
      ) : null}
      <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Fatia ativa</label>
      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" disabled={busy} onClick={submit}>{busy ? "Salvando…" : "Salvar fatia"}</button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pedido premiado
// ---------------------------------------------------------------------------
function RafflesTab({ raffles, admin, onChange, onEdit }: { raffles: Raffle[]; admin: boolean; onChange: () => void; onEdit: (r: Raffle) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const act = async (r: Raffle, action: "ativar" | "cancelar" | "sortear" | "entregue") => {
    setBusy(r.id);
    setError(null);
    const { error: err } = await getSupabase().rpc("city_raffle_action", { raffle: r.id, action });
    setBusy(null);
    if (err) setError(err.message);
    else onChange();
  };

  if (!raffles.length) {
    return <div className="card"><p className="muted">Nenhum sorteio ainda. Crie um, escolha o prêmio e o período, e ative quando quiser que comece a valer.</p></div>;
  }
  return (
    <section className="card">
      <p className="muted small-up">Cada pedido do app entregue no período vale um número. O sistema sorteia sozinho na hora marcada e guarda o registro.</p>
      {error ? <p className="error">{error}</p> : null}
      <table className="table">
        <thead><tr><th>Sorteio</th><th>Período</th><th>Regras</th><th>Números</th><th>Situação</th><th /></tr></thead>
        <tbody>
          {raffles.map((r) => {
            const winner = r.draws.find((d) => d.status !== "expirado");
            const expired = r.draws.filter((d) => d.status === "expirado").length;
            const ended = new Date(r.ends_at) <= new Date();
            return (
              <tr key={r.id} className={r.status === "cancelado" ? "faded" : ""}>
                <td><strong>{r.title}</strong><div className="muted small-up">Prêmio: {r.prize}</div></td>
                <td className="small-up">{when(r.starts_at)} até {when(r.ends_at)}<div className="muted">sorteio em {when(r.draw_at)}</div></td>
                <td className="small-up">{r.min_order_cents ? `pedido a partir de ${brl(r.min_order_cents)}` : "qualquer pedido"}
                  <div className="muted">{plural(r.claim_days, "dia", "dias")} para resgatar</div></td>
                <td>{r.tickets}<div className="muted small-up">{plural(r.participants, "cliente", "clientes")}</div></td>
                <td className="small-up">
                  <span className={`tag ${r.status === "ativo" || r.status === "sorteado" ? "pay-paid" : "pay-due"}`}>{RAFFLE_STATUS[r.status]}</span>
                  {winner ? (
                    <div>Número {winner.number}: {winner.customer_name ?? "cliente"}, pedido #{winner.order_number}
                      <div className="muted">{RAFFLE_DRAW_STATUS[winner.status]}{winner.status === "aguardando" ? ` (até ${when(winner.claim_until)})` : ""}</div></div>
                  ) : r.status === "encerrado" ? <div className="muted">Sem ganhador</div> : null}
                  {expired ? <div className="muted">{plural(expired, "sorteado não resgatou", "sorteados não resgataram")} no prazo</div> : null}
                </td>
                <td>{admin ? (
                  <div className="actions">
                    {r.status === "rascunho" || r.status === "ativo" ? <button className="btn sm" onClick={() => onEdit(r)}>Editar</button> : null}
                    {r.status === "rascunho" ? <button className="btn sm primary" disabled={busy === r.id} onClick={() => act(r, "ativar")}>Ativar</button> : null}
                    {r.status === "ativo" && ended ? <button className="btn sm primary" disabled={busy === r.id} onClick={() => act(r, "sortear")}>Sortear agora</button> : null}
                    {r.status === "rascunho" || r.status === "ativo" ? <button className="btn sm" disabled={busy === r.id} onClick={() => act(r, "cancelar")}>Cancelar</button> : null}
                    {r.status === "sorteado" && winner ? <button className="btn sm primary" disabled={busy === r.id} onClick={() => act(r, "entregue")}>Prêmio entregue</button> : null}
                  </div>
                ) : null}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function RaffleForm({ item, onDone, onClose }: { item: Partial<Raffle>; onDone: () => void; onClose: () => void }) {
  const { save, busy, error } = useSave("city_save_raffle", onDone);
  const [title, setTitle] = useState(item.title ?? "");
  const [prize, setPrize] = useState(item.prize ?? "");
  const [from, setFrom] = useState(toLocalInput(item.starts_at ?? null));
  const [to, setTo] = useState(toLocalInput(item.ends_at ?? null));
  const [draw, setDraw] = useState(toLocalInput(item.draw_at ?? null));
  const [minOrder, setMinOrder] = useState(fromCents(item.min_order_cents));
  const [days, setDays] = useState(String(item.claim_days ?? 7));

  return (
    <div className="card form-card">
      <FormHead title={item.id ? "Editar sorteio" : "Novo sorteio"} onClose={onClose} />
      <label className="field">Nome do sorteio<input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="Pedido premiado de sexta" /></label>
      <label className="field">Prêmio<input value={prize} maxLength={120} onChange={(e) => setPrize(e.target.value)} placeholder="Uma pizza grande" /></label>
      <div className="fields-2">
        <label className="field">Começa em<input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Sorteio começa em" /></label>
        <label className="field">Termina em<input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Sorteio termina em" /></label>
      </div>
      <label className="field">Hora do sorteio<input type="datetime-local" value={draw} onChange={(e) => setDraw(e.target.value)} aria-label="Hora do sorteio" /></label>
      <p className="muted small-up">Em branco, o sorteio sai 2 horas depois do fim, para dar tempo de os últimos pedidos serem entregues.</p>
      <div className="fields-2">
        <label className="field">Pedido mínimo para concorrer (R$)<input value={minOrder} inputMode="decimal" onChange={(e) => setMinOrder(e.target.value)} placeholder="sem mínimo" /></label>
        <label className="field">Prazo para resgatar (dias)<input value={days} inputMode="numeric" onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} /></label>
      </div>
      <p className="muted small-up">Se o ganhador não pedir o prêmio no prazo, o sistema sorteia outro cliente.</p>
      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" disabled={busy}
        onClick={() => save({ id: item.id ?? null, title, prize, starts_at: fromLocalInput(from), ends_at: fromLocalInput(to), draw_at: fromLocalInput(draw),
          min_order_cents: toCents(minOrder), claim_days: Number(days) || 7 })}>
        {busy ? "Salvando…" : item.id ? "Salvar sorteio" : "Criar sorteio"}
      </button>
    </div>
  );
}
