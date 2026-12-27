"use client";

// Caixa do dia (vindo do MD Financeiro): a central confere, pedido a pedido, o dinheiro que o
// entregador recebeu do cliente e devolveu à loja. Na outra aba, vales, bonificações e descontos.
import { RowMenu, Loading } from "@/components/ui";
import { useEffect, useState } from "react";
import {
  CASH_STATUS_LABEL, cashChangeCents, cashMessage, cashOpenCents, cashTotals, parseBRL, splitInstallments,
  validPartial, whatsappLink, type CashOrder, plural } from "@app/shared";
import { revealPhone } from "@/components/private-phone";
import { getSupabase } from "@/lib/supabase";
import { brl, useCity } from "./city-context";
import { Ico } from "@/components/viz";

type Partner = {
  id: string; name: string; phone: string | null; received_cents: number; returned_cents: number;
  locked: boolean; messaged_at: string | null; orders: CashOrder[];
};
type CashDay = {
  day: string; today: string; can_adjust: boolean; pix_key: string | null; pix_holder: string | null; note: string | null;
  older_open: { orders: number; cents: number; last_day: string | null };
  partners: Partner[];
};
type Parcel = { week: string; amount_cents: number; closed: boolean };
type Adjustment = {
  id: string; partner_id: string; partner_name: string; kind: "vale" | "bonificacao" | "desconto"; total_cents: number;
  installments: number; first_week: string; note: string | null; created_at: string; canceled_at: string | null; parcels: Parcel[];
};
type Adjustments = { can_adjust: boolean; this_week: string; partners: { id: string; name: string }[]; items: Adjustment[] };

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("pt-BR", { weekday: "long", timeZone: "UTC" });
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const KIND: Record<Adjustment["kind"], string> = { vale: "Vale", bonificacao: "Bonificação", desconto: "Desconto" };
const reais = (v: string): number | null => {
  try { return parseBRL(v); } catch { return null; }
};

export function CashPage() {
  const [tab, setTab] = useState<"dinheiro" | "ajustes">("dinheiro");
  return (
    <>
      <div className="row">
        <div>
          <p className="muted">O entregador recebe do cliente e devolve o dinheiro para a loja</p>
          <h1 className="h1">Caixa</h1>
        </div>
        <div className="seg">
          <button className={tab === "dinheiro" ? "on" : ""} onClick={() => setTab("dinheiro")}>Dinheiro do dia</button>
          <button className={tab === "ajustes" ? "on" : ""} onClick={() => setTab("ajustes")}>Vales e descontos</button>
        </div>
      </div>
      {tab === "dinheiro" ? <MoneyTab /> : <AdjustmentsTab />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Dinheiro do dia
// ---------------------------------------------------------------------------
function MoneyTab() {
  const { city } = useCity();
  const [day, setDay] = useState<string | null>(null);
  const [data, setData] = useState<CashDay | null>(null);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [partial, setPartial] = useState<{ order: CashOrder; value: string; note: string; kind: "parcial" | "problema" } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pix, setPix] = useState<{ key: string; holder: string } | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_cash_day", day ? { city: city.id, day } : { city: city.id }).then(({ data: d, error: err }) => {
      if (!active) return;
      if (err) setError(err.message);
      else { setData(d as unknown as CashDay); setNote(null); }
    });
    return () => { active = false; };
  }, [city.id, day, version]);

  if (!data) return error ? <p className="error">{error}</p> : <Loading kind="page" label="Somando o dinheiro do dia…" />;

  const all = data.partners.flatMap((p) => p.orders);
  const totals = cashTotals(all);
  // No pico a lista passa de 20 pessoas: quem está com mais dinheiro em aberto aparece primeiro
  const partners = data.partners.filter((p) => !onlyOpen || cashTotals(p.orders).open > 0)
    .sort((a, b) => cashTotals(b.orders).open - cashTotals(a.orders).open || a.name.localeCompare(b.name));

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true);
    setError(null);
    const { error: err } = await fn();
    setBusy(false);
    if (err) setError(err.message);
    setVersion((v) => v + 1);
  };
  const check = (order: CashOrder, status: string, returned?: number, why?: string) =>
    run(() => getSupabase().rpc("city_check_cash", { order_id: order.id, status, returned_cents: returned, note: why }));

  const savePartial = async () => {
    if (!partial) return;
    if (partial.kind === "problema") {
      await check(partial.order, "problema", undefined, partial.note);
    } else {
      const cents = reais(partial.value);
      if (cents === null || !validPartial(cents, partial.order.total_cents)) {
        setError(`No parcial, o valor devolvido precisa ser maior que zero e menor que ${brl(partial.order.total_cents)}.`);
        return;
      }
      await check(partial.order, "parcial", cents, partial.note);
    }
    setPartial(null);
  };

  const message = (p: Partner) => {
    const text = cashMessage({ partnerName: p.name, day: data.day, orders: p.orders, pixKey: data.pix_key, pixHolder: data.pix_holder });
    if (!text || !p.phone) return;
    // O telefone chega escondido: o número inteiro é buscado na hora (e a consulta fica registrada).
    // A aba é aberta antes da busca para o navegador não bloquear.
    const tab = window.open("", "_blank");
    void revealPhone(p.id).then((r) => {
      const link = whatsappLink(r.phone, text);
      if (!link) { tab?.close(); setError(r.error ?? "Este entregador não tem WhatsApp cadastrado."); return; }
      if (tab) { tab.opener = null; tab.location.href = link; } else window.location.href = link;
      void run(() => getSupabase().rpc("city_cash_messaged", { city: city.id, partner: p.id, day: data.day }));
    });
  };

  return (
    <>
      <div className="row">
        <p className="muted">
          <button className="linkbtn" onClick={() => setDay(addDays(data.day, -1))} aria-label="Dia anterior"><Ico name="voltar" size={16} /></button>{" "}
          <strong>{ddmm(data.day)}</strong> · {weekday(data.day)}{data.day === data.today ? " · hoje" : ""}{" "}
          <button className="linkbtn" disabled={data.day >= data.today} onClick={() => setDay(addDays(data.day, 1))} aria-label="Próximo dia"><Ico name="avancar" size={16} /></button>
        </p>
        <label className="check">
          <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> só quem tem dinheiro em aberto
        </label>
      </div>

      {data.older_open.orders > 0 && data.older_open.last_day ? (
        <div className="tip row">
          <div>
            <strong>Dias anteriores com dinheiro em aberto</strong>
            <span>{plural(data.older_open.orders, "pedido", "pedidos")} somando {brl(data.older_open.cents)} ainda sem confirmação.</span>
          </div>
          <button className="btn sm" onClick={() => setDay(data.older_open.last_day)}>Ver {ddmm(data.older_open.last_day)}</button>
        </div>
      ) : null}

      <div className="kpis">
        <div className="card kpi"><p>Recebido em dinheiro</p><strong>{brl(totals.received)}</strong><p>{plural(totals.orders, "pedido", "pedidos")}</p></div>
        <div className="card kpi"><p>Devolvido para a loja</p><strong>{brl(totals.returned)}</strong><p>entregou ou parcial</p></div>
        <div className="card kpi"><p>Em aberto</p><strong>{brl(totals.open)}</strong><p>{totals.waiting} aguardando · {totals.problems} com problema</p></div>
        <div className="card kpi"><p>Entregadores com dinheiro</p><strong>{data.partners.length}</strong>
          <p>{data.partners.filter((p) => cashTotals(p.orders).open > 0).length} com dinheiro em aberto</p></div>
      </div>
      {error ? <p className="error">{error}</p> : null}

      {partners.length === 0 ? (
        <div className="card"><p>{data.partners.length === 0 ? "Nenhum pedido pago em dinheiro neste dia." : "Ninguém com dinheiro em aberto neste dia."}</p></div>
      ) : null}

      {partners.map((p) => {
        const t = cashTotals(p.orders);
        const text = cashMessage({ partnerName: p.name, day: data.day, orders: p.orders, pixKey: data.pix_key, pixHolder: data.pix_holder });
        const hasWhats = !!p.phone;
        return (
          <section className="card cash-partner" key={p.id}>
            <div className="row">
              <div>
                <h2>{p.name}</h2>
                <p className={hasWhats ? "" : "error-text"}>
                  {p.phone ?? "sem WhatsApp cadastrado"}
                  {p.messaged_at ? ` · mensagem enviada às ${hhmm(p.messaged_at)}` : ""}
                  {p.locked ? " · semana já paga" : ""}
                </p>
              </div>
              <div className="row-left">
                <div className="cash-sum"><span>recebeu</span><strong>{brl(t.received)}</strong></div>
                <div className={`cash-sum ${t.open > 0 ? "error-text" : ""}`}><span>em aberto</span><strong>{brl(t.open)}</strong></div>
                <button className="btn sm" disabled={busy || p.locked || t.waiting === 0}
                  onClick={() => run(() => getSupabase().rpc("city_check_cash_all", { city: city.id, partner: p.id, day: data.day }))}>
                  <Ico name="pronto" size={14} className="ico-inline" /> Tudo entregue
                </button>
                <button className="btn sm primary" disabled={busy || !text || !hasWhats} onClick={() => message(p)}>Mandar mensagem</button>
              </div>
            </div>
            <table className="table">
              <tbody>
                {p.orders.map((o) => {
                  const change = cashChangeCents(o);
                  return (
                    <tr key={o.id}>
                      <td><strong>#{o.number}</strong> <span className="muted small-up">{hhmm(o.at)}</span></td>
                      <td>{o.store_name}{o.note ? <div className="muted small-up">{o.note}</div> : null}</td>
                      <td className="price">{brl(o.total_cents)}
                        {change > 0 && o.change_for_cents ? <div className="muted small-up">troco p/ {brl(o.change_for_cents)}</div> : null}
                        {o.status === "parcial" ? <div className="error-text small-up">falta {brl(cashOpenCents(o))}</div> : null}
                      </td>
                      <td><span className={`tag cash-${o.status}`}>{CASH_STATUS_LABEL[o.status]}</span></td>
                      <td>
                        {p.locked ? null : o.status === "aguardando" ? (
                          <span className="cell-actions">
                            <button className="btn sm" disabled={busy} onClick={() => check(o, "entregou")}>Entregou</button>
                            <RowMenu label={`pedido ${o.number}`} items={[
                              { label: "Devolveu só uma parte", onClick: () => setPartial({ order: o, value: "", note: "", kind: "parcial" }) },
                              { label: "Problema com o dinheiro", danger: true, onClick: () => setPartial({ order: o, value: "", note: "", kind: "problema" }) },
                            ]} />
                          </span>
                        ) : (
                          <span className="cell-actions">
                            {o.status !== "entregou" ? <button className="btn sm" disabled={busy} onClick={() => check(o, "entregou")}>Entregou</button> : null}
                            <button className="linkbtn" disabled={busy} onClick={() => check(o, "aguardando")}>desfazer</button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      })}

      <section className="card">
        <h2>Observação do dia</h2>
        <textarea className="input cash-note" rows={2} placeholder="Algo que precisa ficar anotado sobre o caixa deste dia"
          value={note ?? data.note ?? ""} onChange={(e) => setNote(e.target.value)} />
        <div className="row">
          <span className="muted small-up">
            {data.pix_key ? `Pix da central na mensagem: ${data.pix_key}${data.pix_holder ? ` (${data.pix_holder})` : ""}` : "Sem chave Pix da central na mensagem de cobrança."}{" "}
            {data.can_adjust ? <button className="linkbtn" onClick={() => setPix({ key: data.pix_key ?? "", holder: data.pix_holder ?? "" })}>alterar</button> : null}
          </span>
          <button className="btn sm" disabled={busy || note === null || note === (data.note ?? "")}
            onClick={() => run(() => getSupabase().rpc("city_set_cash_note", { city: city.id, day: data.day, note: note ?? "" }))}>
            Salvar observação
          </button>
        </div>
      </section>

      {partial ? (
        <div className="drawer-bg" onClick={() => setPartial(null)}>
          <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label="Conferir pedido">
            <h2>{partial.kind === "parcial" ? "Devolveu só uma parte" : "Problema com o dinheiro"}</h2>
            <p className="muted">Pedido #{partial.order.number} · {partial.order.store_name} · {brl(partial.order.total_cents)}</p>
            {partial.kind === "parcial" ? (
              <label className="field">Quanto ele devolveu (R$)
                <input inputMode="decimal" autoFocus placeholder="0,00" value={partial.value} onChange={(e) => setPartial({ ...partial, value: e.target.value })} />
              </label>
            ) : (
              <p className="muted">Nada é abatido enquanto o pedido estiver com problema. O valor continua descontado do entregador no repasse até você resolver.</p>
            )}
            <label className="field">Observação
              <input placeholder={partial.kind === "parcial" ? "Ex.: faltou troco" : "Ex.: cliente diz que pagou por Pix"} value={partial.note}
                onChange={(e) => setPartial({ ...partial, note: e.target.value })} />
            </label>
            {partial.kind === "parcial" ? (
              <p className="muted small-up">O que faltar continua descontado do entregador no repasse de segunda.</p>
            ) : null}
            <div className="row">
              <button className="btn" onClick={() => setPartial(null)}>Cancelar</button>
              <button className="btn primary" disabled={busy} onClick={savePartial}>Salvar</button>
            </div>
          </aside>
        </div>
      ) : null}

      {pix ? (
        <div className="drawer-bg" onClick={() => setPix(null)}>
          <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label="Pix da central">
            <h2>Pix da central</h2>
            <p className="muted">Vai na mensagem de cobrança, para o entregador que não conseguir devolver o dinheiro na loja.</p>
            <label className="field">Chave Pix
              <input value={pix.key} onChange={(e) => setPix({ ...pix, key: e.target.value })} />
            </label>
            <label className="field">Titular
              <input value={pix.holder} onChange={(e) => setPix({ ...pix, holder: e.target.value })} />
            </label>
            <div className="row">
              <button className="btn" onClick={() => setPix(null)}>Cancelar</button>
              <button className="btn primary" disabled={busy} onClick={async () => {
                await run(() => getSupabase().rpc("city_set_cash_pix", { city: city.id, pix_key: pix.key, pix_holder: pix.holder }));
                setPix(null);
              }}>Salvar</button>
            </div>
          </aside>
        </div>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Vales, bonificações e descontos
// ---------------------------------------------------------------------------
function AdjustmentsTab() {
  const { city } = useCity();
  const [data, setData] = useState<Adjustments | null>(null);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<{ partner: string; kind: Adjustment["kind"]; value: string; installments: number; nextWeek: boolean; note: string } | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_adjustments", { city: city.id }).then(({ data: d, error: err }) => {
      if (!active) return;
      if (err) setError(err.message);
      else setData(d as unknown as Adjustments);
    });
    return () => { active = false; };
  }, [city.id, version]);

  if (!data) return error ? <p className="error">{error}</p> : <Loading kind="page" label="Carregando os lançamentos…" />;

  const cents = form ? reais(form.value) : null;
  const parts = form && cents ? splitInstallments(cents, form.installments) : [];
  const firstWeek = form?.nextWeek ? addDays(data.this_week, 7) : data.this_week;

  const save = async () => {
    if (!form) return;
    if (!form.partner) { setError("Escolha o entregador."); return; }
    if (!cents || cents <= 0 || parts.length === 0) { setError("Informe um valor maior que zero."); return; }
    setBusy(true);
    setError(null);
    const { error: err } = await getSupabase().rpc("city_add_adjustment", {
      city: city.id, partner: form.partner, kind: form.kind, total_cents: cents, installments: form.installments, first_week: firstWeek, note: form.note,
    });
    setBusy(false);
    if (err) { setError(err.message); return; }
    setForm(null);
    setVersion((v) => v + 1);
  };
  const cancel = async (a: Adjustment) => {
    setBusy(true);
    setError(null);
    const { error: err } = await getSupabase().rpc("city_cancel_adjustment", { adjustment: a.id });
    setBusy(false);
    if (err) setError(err.message);
    setVersion((v) => v + 1);
  };

  return (
    <>
      <div className="row">
        <p className="muted">Vale e desconto saem do repasse do entregador. Bonificação entra. Parcelado, cai uma parcela por semana.</p>
        {data.can_adjust ? (
          <button className="btn primary" onClick={() => { setError(null); setForm({ partner: "", kind: "vale", value: "", installments: 1, nextWeek: false, note: "" }); }}>
            Novo lançamento
          </button>
        ) : <span className="muted small-up">só o franqueado lança</span>}
      </div>
      {error && !form ? <p className="error">{error}</p> : null}

      <table className="table">
        <thead><tr><th>Entregador</th><th>Tipo</th><th>Valor</th><th>Parcelas</th><th>Motivo</th><th /></tr></thead>
        <tbody>
          {data.items.length === 0 ? <tr><td colSpan={6} className="muted td-empty">Nenhum vale, bonificação ou desconto lançado.</td></tr> : null}
          {data.items.map((a) => {
            const open = a.parcels.filter((p) => !p.closed);
            return (
              <tr key={a.id} className={a.canceled_at ? "cash-canceled" : ""}>
                <td><strong>{a.partner_name}</strong><div className="muted small-up">lançado em {ddmm(a.created_at.slice(0, 10))}</div></td>
                <td><span className={`tag adj-${a.kind}`}>{KIND[a.kind]}</span></td>
                <td className="price">{a.kind === "bonificacao" ? "+ " : "− "}{brl(a.total_cents)}</td>
                <td>
                  {a.installments === 1 ? `à vista, semana de ${ddmm(a.first_week)}` : `${a.installments}x a partir de ${ddmm(a.first_week)}`}
                  <div className="muted small-up">
                    {a.canceled_at ? "cancelado" : a.parcels.map((p) => `${ddmm(p.week)}: ${brl(p.amount_cents)}${p.closed ? " (paga)" : ""}`).join(" · ")}
                  </div>
                </td>
                <td>{a.note ?? ""}</td>
                <td>
                  {data.can_adjust && !a.canceled_at && open.length > 0 ? (
                    <button className="linkbtn error-text" disabled={busy} onClick={() => cancel(a)}>
                      {open.length === a.parcels.length ? "cancelar" : `cancelar ${plural(open.length, "parcela", "parcelas")}`}
                    </button>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {form ? (
        <div className="drawer-bg" onClick={() => setForm(null)}>
          <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label="Novo lançamento">
            <h2>Novo lançamento</h2>
            <label className="field">Entregador
              <select value={form.partner} onChange={(e) => setForm({ ...form, partner: e.target.value })}>
                <option value="">Escolha…</option>
                {data.partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <div className="seg">
              {(Object.keys(KIND) as Adjustment["kind"][]).map((k) => (
                <button key={k} className={form.kind === k ? "on" : ""} onClick={() => setForm({ ...form, kind: k })}>{KIND[k]}</button>
              ))}
            </div>
            <div className="fields-2">
              <label className="field">Valor total (R$)
                <input inputMode="decimal" placeholder="0,00" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
              </label>
              <label className="field">Parcelas
                <select value={form.installments} onChange={(e) => setForm({ ...form, installments: Number(e.target.value) })}>
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n === 1 ? "à vista" : `${n} semanas`}</option>)}
                </select>
              </label>
            </div>
            <label className="check">
              <input type="checkbox" checked={form.nextWeek} onChange={(e) => setForm({ ...form, nextWeek: e.target.checked })} /> começar na semana que vem
            </label>
            <label className="field">Motivo
              <input placeholder="Ex.: adiantamento, gasolina, capacete" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </label>
            {parts.length > 0 ? (
              <div className="tip">
                <strong>{form.kind === "bonificacao" ? "Entra no repasse" : "Sai do repasse"}</strong>
                <span>{parts.map((c, i) => `semana de ${ddmm(addDays(firstWeek, 7 * i))}: ${brl(c)}`).join(" · ")}</span>
              </div>
            ) : null}
            {error ? <p className="error">{error}</p> : null}
            <div className="row">
              <button className="btn" onClick={() => setForm(null)}>Cancelar</button>
              <button className="btn primary" disabled={busy} onClick={save}>Lançar</button>
            </div>
          </aside>
        </div>
      ) : null}
    </>
  );
}
