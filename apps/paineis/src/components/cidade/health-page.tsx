"use client";

import { everyWhileVisible } from "@/lib/poll";
import { formatBRL, plural } from "@app/shared";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";
import { capacityShort, type Capacity } from "./capacity-banner";

type Health = {
  checked_at: string;
  printers: { store_id: string; store: string; jobs: number; since: string }[];
  stores: { store_id: string; store: string; orders: number; since: string }[];
  refunds: { id: string; order_id: string; number: number; store: string; amount_cents: number; status: string; reason: string; since: string }[];
  payments: { order_id: string; number: number; store: string; amount_cents: number; since: string }[];
  dispatch: { order_id: string; number: number; store: string; since: string }[];
  courier_late: { order_id: string; number: number; store: string; since: string }[];
  stalled: { order_id: string; number: number; store: string; partner: string; stage: "coleta" | "entrega"; since: string }[];
  sos: { ticket_id: string; partner: string; body: string; since: string }[];
  messages: number;
  online_partners: number;
};

const REFUND: Record<string, string> = { falhou: "falhou depois de 5 tentativas", pendente: "na fila há mais de 30 minutos", aguardando_aprovacao: "esperando a sua aprovação há mais de 2 horas" };
const ago = (iso: string, now: number) => {
  const m = Math.max(1, Math.round((now - new Date(iso).getTime()) / 60000));
  return m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : `há ${plural(Math.round(m / 1440), "dia", "dias")}`;
};

/** Saúde da operação: uma tela só com o que está parado e precisa de alguém olhar. */
export function HealthPage() {
  const { city } = useCity();
  const [data, setData] = useState<Health | null>(null);
  const [capacity, setCapacity] = useState<Capacity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    const load = () => getSupabase().rpc("city_health", { city: city.id }).then(({ data: d, error: e }) => {
      if (!active) return;
      setNow(Date.now());
      if (e) setError(e.message); else { setData(d as unknown as Health); setError(null); }
    });
    const loadCapacity = () => getSupabase().rpc("city_capacity", { city: city.id }).then(({ data: c }) => {
      if (active && c) setCapacity(c as unknown as Capacity);
    });
    load();
    loadCapacity();
    const stopPoll = everyWhileVisible(() => { load(); loadCapacity(); }, 60_000);
    return () => { active = false; stopPoll(); };
  }, [city.id]);

  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Conferindo a operação…</p>;

  const groups: { title: string; ok: string; fix: string; lines: string[] }[] = [
    { title: "Entregadores para a demanda", ok: "Os entregadores estão dando conta dos pedidos.",
      fix: "Chame entregadores pelo grupo da cidade ou ligue o bônus do pico. Na Central dá para ligar o movimento alto (prazo maior para o cliente).",
      lines: capacityShort(capacity) && capacity
        ? [`${plural(capacity.waiting, "pedido esperando", "pedidos esperando")} entregador e ${plural(capacity.free_partners, "entregador livre", "entregadores livres")} (${capacity.online_partners} online)`]
        : [] },
    { title: "SOS de entregador", ok: "Nenhum pedido de socorro aberto.",
      fix: "Ligue para o entregador agora. A localização está no chamado, em Suporte. Responda o chamado quando resolver.",
      lines: (data.sos ?? []).map((x) => `${x.partner} pediu ajuda ${ago(x.since, now)}`) },
    { title: "Loja avisou: motoboy não chegou", ok: "Nenhuma loja esperando entregador além do combinado.",
      fix: "Passe o pedido na mão para um entregador na Central. A loja já pode cancelar sem taxa.",
      lines: (data.courier_late ?? []).map((d) => `Pedido #${d.number} · ${d.store}: loja avisou ${ago(d.since, now)}`) },
    { title: "Entregador parado", ok: "Nenhuma entrega parada.",
      fix: "Fale com o entregador pela conversa do pedido ou passe a entrega para outro na Central.",
      lines: (data.stalled ?? []).map((d) => d.stage === "coleta"
        ? `Pedido #${d.number} · ${d.store}: ${d.partner} aceitou ${ago(d.since, now)} e não chegou na loja`
        : `Pedido #${d.number} · ${d.store}: ${d.partner} coletou ${ago(d.since, now)} e não entregou`) },
    { title: "Impressoras das lojas", ok: "Nenhuma comanda parada na fila de impressão.",
      fix: "Peça para a loja ligar a impressora e abrir o programa de impressão.",
      lines: data.printers.map((p) => `${p.store}: ${plural(p.jobs, "comanda", "comandas")} sem imprimir, a mais antiga ${ago(p.since, now)}`) },
    { title: "Lojas sem responder", ok: "Nenhum pedido esperando aceite há mais de 3 minutos.",
      fix: "A loja pode estar com o som desligado ou com o painel fechado. Ligue para ela.",
      lines: data.stores.map((s) => `${s.store}: ${plural(s.orders, "pedido", "pedidos")} esperando aceite, o primeiro ${ago(s.since, now)}`) },
    { title: "Pedidos prontos sem entregador", ok: "Nenhum pedido pronto esperando entregador há mais de 10 minutos.",
      fix: "Abra a Central e passe o pedido para um entregador, ou ofereça um bônus.",
      lines: data.dispatch.map((d) => `Pedido #${d.number} · ${d.store}: pronto ${ago(d.since, now)}`) },
    { title: "Reembolsos travados", ok: "Nenhum reembolso parado.",
      fix: "Reembolso que falhou precisa ser devolvido pelo painel do Asaas ou do Mercado Pago. O que espera aprovação fica na Central.",
      lines: data.refunds.map((r) => `Pedido #${r.number} · ${r.store}: ${formatBRL(r.amount_cents)} ${REFUND[r.status] ?? r.status} (${r.reason})`) },
    { title: "Pagamentos sem devolução", ok: "Nenhum pedido cancelado com pagamento sem devolver.",
      fix: "O cliente pagou, o pedido foi cancelado e não há devolução registrada. Confira no gateway e devolva.",
      lines: data.payments.map((p) => `Pedido #${p.number} · ${p.store}: ${formatBRL(p.amount_cents)} pagos, cancelado ${ago(p.since, now)}`) },
    { title: "Mensagens", ok: "Nenhuma mensagem com erro nas últimas 24 horas.",
      fix: "Confira o WhatsApp e as notificações da operação.",
      lines: data.messages > 0 ? [`${data.messages} mensagem(ns) não foram entregues nas últimas 24 horas`] : [] },
  ];
  const bad = groups.filter((g) => g.lines.length > 0).length;

  return (
    <>
      <div className="row">
        <div><p className="muted">{city.name} · atualiza sozinho a cada minuto</p><h1 className="h1">Saúde da operação</h1></div>
        <span className="tag" style={bad ? { color: "#92400e", background: "#fff7e6" } : { color: "#15803D", background: "#E7F6EC" }}>
          {bad ? `${plural(bad, "ponto", "pontos")} de atenção` : "Tudo funcionando"}
        </span>
      </div>
      <p className="muted">{plural(data.online_partners, "entregador online", "entregadores online")} agora.</p>
      <div className="d-grid gap-12">
        {groups.map((g) => (
          <section key={g.title} className="card" aria-label={g.title}>
            <div className="row">
              <h2 className="m-0">{g.title}</h2>
              <span className="tag" style={g.lines.length ? { color: "#92400e", background: "#fff7e6" } : { color: "#15803D", background: "#E7F6EC" }}>
                {g.lines.length ? "Atenção" : "Tudo certo"}
              </span>
            </div>
            {g.lines.length === 0 ? <p className="muted m-0">{g.ok}</p> : (
              <>
                <ul style={{ margin: "8px 0", paddingLeft: 18 }}>{g.lines.map((l) => <li key={l}>{l}</li>)}</ul>
                <p className="muted small-up m-0">{g.fix}</p>
              </>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
