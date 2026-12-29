"use client";

// Repasses de segunda (protótipo 4-painel-cidade/Repasses): o sistema soma tudo; a cidade confere e paga.
import { payoutDueTitle, payoutPeriodClosed } from "@app/shared";
import { PayGroups, usePayGroups } from "./pay-groups";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { brl, useCity } from "./city-context";
import { StoreCharges } from "./store-charges";
import { Loading } from "@/components/ui";
import { Ico } from "@/components/viz";

type Row = {
  id: string; store_id?: string; name: string; pix_key: string | null; amount_cents: number; status: string; paid_at: string | null;
  details: Record<string, number>;
  payout_frequency?: string; period_start?: string; period_end?: string;
};
const FREQUENCY: Record<string, string> = { semanal: "repasse semanal", quinzenal: "repasse quinzenal", mensal: "repasse mensal" };
type Payouts = { week: string; week_end: string; can_pay: boolean; stores: Row[]; partners: Row[]; commission_cents: number };

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const maskPix = (k: string | null) => (!k ? "sem chave Pix" : k.length > 8 ? `Pix ··· ${k.slice(-4)}` : `Pix: ${k}`);
const STATUS: Record<string, string> = { pago: "Pago", cobranca_enviada: "Cobrança enviada", recebido: "Recebido", aguardando_conferencia: "" };

export function PayoutsPage() {
  const { city } = useCity();
  const [week, setWeek] = useState<string | null>(null);
  const [data, setData] = useState<Payouts | null>(null);
  const [tab, setTab] = useState<"lojas" | "entregadores">("lojas");
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const groups = usePayGroups(city.id, version);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_payouts", week ? { city: city.id, week } : { city: city.id }).then(({ data: d, error: err }) => {
      if (!active) return;
      if (err) setError(err.message);
      else setData(d as unknown as Payouts);
    });
    return () => { active = false; };
  }, [city.id, week, version]);

  if (!data) return error ? <p className="error">{error}</p> : <Loading kind="page" label="Somando a semana…" />;

  const lojas = tab === "lojas";
  const rows = lojas ? data.stores : data.partners;
  const positive = (r: Row[]) => r.filter((x) => x.amount_cents > 0).reduce((a, x) => a + x.amount_cents, 0);
  const toStores = positive(data.stores);
  const toPartners = positive(data.partners);
  // Período que ainda não terminou não pode ser pago nem cobrado: os pedidos dos dias que faltam ficariam de fora
  const closed = (r: Row) => payoutPeriodClosed(r.period_end ?? data.week_end);
  // Loja de um grupo é paga no acerto do grupo (um Pix só), não sozinha
  const groupOf = (r: Row) => groups.find((g) => r.store_id && g.store_ids.includes(r.store_id));
  const pendingPay = [...data.stores.filter((r) => !groupOf(r)), ...data.partners].filter((r) => r.status === "aguardando_conferencia" && r.amount_cents > 0 && closed(r));
  // O total em destaque é só o que ainda falta pagar; o que já foi pago fica no texto de baixo
  const unpaid = [...data.stores, ...data.partners].filter((r) => r.status === "aguardando_conferencia" && r.amount_cents > 0);
  const settled = [...data.stores, ...data.partners].filter((r) => r.status === "pago");
  const paidCount = [...data.stores, ...data.partners].filter((r) => r.status !== "aguardando_conferencia").length;
  const due = payoutDueTitle({ due: addDays(data.week, 7), open: unpaid.length, settled: settled.length });

  const mark = async (ids: string[], status: string) => {
    setBusy(true);
    setError(null);
    const { error: err } = await getSupabase().rpc("city_mark_payouts", { ids, status });
    setBusy(false);
    if (err) setError(err.message);
    setVersion((v) => v + 1);
  };

  const csv = () => {
    const head = lojas
      ? ["Loja", "Chave Pix", "Pedidos", "Pago no app", "Recebido pela loja", "Dinheiro com entregador", "Comissão", "Não atendido", "Período", "Saldo", "Situação"]
      : ["Entregador", "Chave Pix", "Entregas", "Taxas de entrega", "Bônus e metas", "Dinheiro em mãos", "Dinheiro devolvido à loja", "Vales, bonificações e descontos", "Saldo", "Situação"];
    const money = (c: number) => (c / 100).toFixed(2).replace(".", ",");
    const lines = rows.map((r) => (lojas
      ? [r.name, r.pix_key ?? "", r.details.orders, money(r.details.online_cents ?? 0), money(r.details.store_collected_cents ?? 0),
         money(r.details.partner_collected_cents ?? 0), money(r.details.commission_cents ?? 0), money(r.details.unattended_fee_cents ?? 0), r.period_start && r.period_end ? `${ddmm(r.period_start)} a ${ddmm(r.period_end)}` : "", money(r.amount_cents), STATUS[r.status] || "A conferir"]
      : [r.name, r.pix_key ?? "", r.details.deliveries, money(r.details.fees_cents ?? 0), money(r.details.bonus_cents ?? 0),
         money(r.details.cash_cents ?? 0), money(r.details.cash_returned_cents ?? 0), money(r.details.adjustments_cents ?? 0), money(r.amount_cents), STATUS[r.status] || "A conferir"]));
    const text = [head, ...lines].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `repasses-${tab}-${data.week}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="row">
        <div>
          <p className="muted">
            <button className="linkbtn" onClick={() => setWeek(addDays(data.week, -7))} aria-label="Semana anterior"><Ico name="voltar" size={16} /></button>{" "}
            Semana de {ddmm(data.week)} a {ddmm(data.week_end)} · fecha no domingo às 23h59{" "}
            <button className="linkbtn" onClick={() => setWeek(addDays(data.week, 7))} aria-label="Próxima semana"><Ico name="avancar" size={16} /></button>
          </p>
          <h1 className="h1">Repasses de segunda</h1>
        </div>
        <div className="row">
          <button className="btn" onClick={csv}>Baixar relatório (planilha)</button>
          {data.can_pay ? (
            <button className="btn primary" disabled={busy || pendingPay.length === 0} onClick={() => mark(pendingPay.map((r) => r.id), "pago")}>
              {pendingPay.length === 0 ? "Tudo pago nesta semana" : `Conferi, marcar ${pendingPay.length} como pagos`}
            </button>
          ) : null}
        </div>
      </div>

      <div className="kpis">
        <div className="card kpi"><p>{due.late ? <span className="warn-text">{due.text}</span> : due.text}</p><strong>{brl(positive(unpaid.length ? unpaid : settled))}</strong>
          <p>{paidCount ? `${paidCount} já ${paidCount === 1 ? "resolvido" : "resolvidos"}` : unpaid.length ? "nenhum pago ainda" : ""}</p></div>
        <div className="card kpi"><p>Para as lojas</p><strong>{brl(toStores)}</strong></div>
        <div className="card kpi"><p>Para os entregadores</p><strong>{brl(toPartners)}</strong></div>
        <div className="card kpi"><p>Fica com você (comissão)</p><strong>{brl(data.commission_cents)}</strong></div>
      </div>

      <div className="tip">
        <strong>O sistema já somou tudo</strong>
        <span>
          Vendas pagas no app (o valor entra na conta da operação e a parte da loja vai neste repasse), o que ficou em dinheiro com a loja ou com o entregador, a comissão e as taxas.
          Confira, pague pelo app do seu banco e marque aqui. O Pix automático em lote entra quando a conta do Asaas estiver ligada.
        </span>
      </div>

      <div className="row">
        <div className="seg">
          <button className={lojas ? "on" : ""} onClick={() => setTab("lojas")}>Lojas ({data.stores.length})</button>
          <button className={!lojas ? "on" : ""} onClick={() => setTab("entregadores")}>Entregadores ({data.partners.length})</button>
        </div>
        <span className="muted small-up">Saldo negativo = ficou com mais dinheiro do que devia: cobre por Pix ou desconte na semana seguinte.</span>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {lojas ? <PayGroups cityId={city.id} groups={groups} rows={data.stores} canPay={data.can_pay} closed={(r) => payoutPeriodClosed(r.period_end ?? data.week_end)} onChange={() => setVersion((v) => v + 1)} /> : null}

      <div className="table-wrap"><table className="table">
        <thead>
          <tr>
            <th>{lojas ? "Loja" : "Entregador"}</th>
            <th>{lojas ? "Pago no app" : "Taxas de entrega"}</th>
            <th>{lojas ? "Recebido pela loja" : "Bônus e metas"}</th>
            <th>{lojas ? "Dinheiro com entregador" : "Dinheiro em mãos"}</th>
            <th>{lojas ? "Comissão" : "Entregas"}</th>
            <th>Saldo</th>
            <th>Ação</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? <tr><td colSpan={7} className="muted td-empty">Nenhum movimento nesta semana.</td></tr> : null}
          {rows.map((r) => {
            const neg = r.amount_cents < 0;
            const open = r.status === "aguardando_conferencia";
            return (
              <tr key={r.id}>
                <td className="col-main"><strong>{r.name}</strong><div className="muted small-up">{lojas ? plural(r.details.orders, "pedido") : plural(r.details.deliveries, "entrega")} · {maskPix(r.pix_key)}{lojas && r.period_start && r.period_end ? ` · ${FREQUENCY[r.payout_frequency ?? "semanal"]}, de ${ddmm(r.period_start)} a ${ddmm(r.period_end)}` : ""}</div></td>
                <td className="price">{brl(lojas ? r.details.online_cents ?? 0 : r.details.fees_cents ?? 0)}</td>
                <td className="price">{brl(lojas ? r.details.store_collected_cents ?? 0 : r.details.bonus_cents ?? 0)}</td>
                <td className="price">{lojas ? brl(r.details.partner_collected_cents ?? 0) : (r.details.cash_cents ? `− ${brl(r.details.cash_cents)}` : brl(0))}
                  {r.details.cash_returned_cents ? <div className="muted small-up">{lojas ? "ficou na loja" : "devolveu"} {brl(r.details.cash_returned_cents)}</div> : null}
                  {!lojas && r.details.adjustments_cents ? <div className="muted small-up">vales e ajustes {brl(r.details.adjustments_cents)}</div> : null}</td>
                <td className="price">{lojas ? `− ${brl(r.details.commission_cents ?? 0)}` : r.details.deliveries}{lojas && r.details.unattended_fee_cents ? <div className="muted small-up">− {brl(r.details.unattended_fee_cents)} não atendido</div> : null}{lojas && r.details.free_delivery_cents ? <div className="muted small-up">− {brl(r.details.free_delivery_cents)} frete grátis</div> : null}{lojas && r.details.missing_item_cents ? <div className="muted small-up">− {brl(r.details.missing_item_cents)} item que faltou</div> : null}</td>
                <td className={`price ${neg ? "error-text" : ""}`}><strong>{brl(r.amount_cents)}</strong></td>
                <td>
                  {!open ? <span className="tag pay-paid">{STATUS[r.status]}</span>
                    : lojas && groupOf(r) ? <span className="muted small-up">no grupo {groupOf(r)!.name}</span>
                    : !data.can_pay ? <span className="muted small-up">só o franqueado</span>
                    : r.amount_cents === 0 ? <span className="muted small-up">nada a pagar</span>
                    : !closed(r) ? <span className="muted small-up">o período ainda não fechou</span>
                    : neg ? <button className="btn sm danger" disabled={busy} onClick={() => mark([r.id], "cobranca_enviada")}>Cobrar por Pix</button>
                    : <button className="btn sm" disabled={busy} onClick={() => mark([r.id], "pago")}>Marcar como pago</button>}
                  {r.status === "cobranca_enviada" && data.can_pay ? (
                    <button className="linkbtn small-up" disabled={busy} onClick={() => mark([r.id], "recebido")}> recebi</button>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table></div>
      <StoreCharges key={version} />
    </>
  );
}

function plural(n: number | undefined, word: string) {
  const v = n ?? 0;
  return `${v} ${v === 1 ? word : `${word}s`}`;
}
