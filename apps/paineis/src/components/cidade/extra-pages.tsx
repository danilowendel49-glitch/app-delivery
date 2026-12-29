"use client";

// Telas da cidade trazidas do inventário: clientes, taxas e regras, e moderação das avaliações.
import { Loading, RowMenu, ShowMore } from "@/components/ui";
import { HOLIDAY_BLOCKS, whatsappGroupLink, type HolidayBlock } from "@app/shared";
import { useEffect, useState } from "react";
import { MoneyInput } from "@/components/loja/money-input";
import { Drawer } from "@/components/loja/product-editor";
import { Stars } from "@/components/loja/extra-pages";
import { statusInfo } from "@/components/pedidos/status";
import { DailySummaryCard } from "@/components/cidade/daily-summary";
import { AssistantCard, CopilotCard, PartnerAssistantCard, StoreAiCard, WeekAiToggleCard, WhatsAppOrderCard } from "@/components/cidade/assistant-card";
import { PrivatePhone } from "@/components/private-phone";
import { getSupabase } from "@/lib/supabase";
import { RainCard } from "./rain";
import { Surcharges } from "./surcharges";
import { brl, useCity } from "./city-context";
import { ChangePhone } from "./security-page";
import { PendingInvites, PreregisterForm } from "./customer-preregister";
import { CustomerCodeRule } from "./customer-code-rule";

const dateBR = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const cleanName = (n: string | null) => (n ?? "Cliente").replace(/\s*\(teste\)\s*/i, "").trim() || "Cliente";
const pct = (bp: number | null) => (bp == null ? "" : String(bp / 100).replace(".", ","));
const toBp = (text: string) => {
  const n = Number(text.replace(",", "."));
  return text.trim() === "" || Number.isNaN(n) ? null : Math.round(n * 100);
};

// ---------------------------------------------------------------------------
// Clientes
// ---------------------------------------------------------------------------
type Customer = { id: string; full_name: string | null; phone: string | null; created_at: string; orders: number; spent_cents: number; last_order_at: string | null; cancelled: number };
type CustomerList = { total: number; counts: Record<string, number>; rows: Customer[] };
const FILTERS = [["todos", "Todos"], ["novos", "Novos (30 dias)"], ["fieis", "Fiéis (5+ pedidos)"], ["sumidos", "Sumidos (30+ dias)"], ["sem_pedido", "Nunca pediram"]] as const;

export function CustomersPage() {
  const { city } = useCity();
  const [filter, setFilter] = useState<string>("todos");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<CustomerList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Customer | null>(null);
  const [adding, setAdding] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_customers", { city: city.id, search: query || undefined, filter, page }).then(({ data: d, error: err }) => {
      if (!active) return;
      if (err) setError(err.message); else setData(d as unknown as CustomerList);
    });
    return () => { active = false; };
  }, [city.id, query, filter, page, version]);

  const csv = () => {
    if (!data) return;
    const lines = [["Nome", "Telefone", "Pedidos", "Total gasto", "Último pedido", "Cadastro"],
      ...data.rows.map((c) => [cleanName(c.full_name), c.phone ?? "", c.orders, (c.spent_cents / 100).toFixed(2).replace(".", ","), c.last_order_at ? dateBR(c.last_order_at) : "", dateBR(c.created_at)])];
    const text = lines.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `clientes-${filter}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="row">
        <div><p className="muted">{city.name} · quem já comprou ou se cadastrou</p><h1 className="h1">Clientes</h1></div>
        <div className="row-left">
          <button className="btn" onClick={csv} disabled={!data || data.rows.length === 0}>Baixar planilha</button>
          <button className="btn primary" onClick={() => setAdding(true)}>Cadastrar cliente</button>
        </div>
      </div>
      <PendingInvites version={version} onChange={() => setVersion((v) => v + 1)} />
      {data ? (
        <div className="kpis">
          <div className="card kpi"><p>Clientes</p><strong>{data.counts.todos}</strong><p>na cidade</p></div>
          <div className="card kpi"><p>Novos</p><strong>{data.counts.novos}</strong><p><span className="muted">nos últimos 30 dias</span></p></div>
          <div className="card kpi"><p>Fiéis</p><strong>{data.counts.fieis}</strong><p><span className="muted">5 pedidos ou mais</span></p></div>
          <div className="card kpi"><p>Sumidos</p><strong>{data.counts.sumidos}</strong><p><span className="muted">sem pedir há 30 dias</span></p></div>
        </div>
      ) : null}
      <div className="row">
        <div className="tabs">
          {FILTERS.map(([k, label]) => (
            <button key={k} className={filter === k ? "on" : ""} onClick={() => { setFilter(k); setPage(0); }}>{label}{data ? <span className="count">{data.counts[k] ?? 0}</span> : null}</button>
          ))}
        </div>
        <form className="row-left" onSubmit={(e) => { e.preventDefault(); setQuery(search.trim()); setPage(0); }}>
          <input className="input" placeholder="Nome ou telefone" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar cliente" />
          <button className="btn sm" type="submit">Buscar</button>
        </form>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {!data ? <Loading kind="table" label="Carregando clientes…" /> : (
        <>
          <table className="table">
            <thead><tr><th>Cliente</th><th>Telefone</th><th className="num">Pedidos</th><th className="num">Total gasto</th><th>Último pedido</th><th>Cadastro</th></tr></thead>
            <tbody>
              {data.rows.length === 0 ? <tr><td colSpan={6} className="muted">Ninguém neste filtro.</td></tr> : null}
              {data.rows.map((c) => (
                <tr key={c.id} className="clickable" onClick={() => setOpen(c)}>
                  <td><strong>{cleanName(c.full_name)}</strong></td>
                  <td>{c.phone ?? "—"}</td>
                  <td className="num">{c.orders}</td>
                  <td className="num">{brl(c.spent_cents)}</td>
                  <td>{c.last_order_at ? dateBR(c.last_order_at) : <span className="muted">nunca</span>}</td>
                  <td>{dateBR(c.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.total > 50 ? (
            <div className="row pager">
              <button className="btn sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
              <span className="muted">Página {page + 1} de {Math.ceil(data.total / 50)}</span>
              <button className="btn sm" disabled={(page + 1) * 50 >= data.total} onClick={() => setPage(page + 1)}>Próxima</button>
            </div>
          ) : null}
        </>
      )}
      {adding ? <Drawer onClose={() => setAdding(false)}><PreregisterForm onDone={() => setVersion((v) => v + 1)} onClose={() => setAdding(false)} /></Drawer> : null}
      {open ? <Drawer onClose={() => setOpen(null)}><CustomerDetail c={open} onClose={() => setOpen(null)} /></Drawer> : null}
    </>
  );
}

type CustomerFile = {
  full_name: string | null; phone: string | null; email: string | null; created_at: string;
  terms_ok: boolean; terms_accepted_at: string | null; marketing_email: boolean;
  referred_by: string | null; friends_referred: number; balance_cents: number;
  stats: { delivered: number; spent_cents: number; avg_cents: number; cancelled: number; first_at: string | null; last_at: string | null;
    coupons_used: number; discount_cents: number; cashback_used_cents: number; pickup: number };
  payments: { method: string; count: number }[];
  top_stores: { name: string; count: number; spent_cents: number }[];
  favorites: string[];
  addresses: { label: string | null; street: string; number: string | null; complement: string | null; reference: string | null; neighborhood: string | null; has_pin: boolean }[];
  reviews: { store: string; store_rating: number | null; partner_rating: number | null; comment: string | null; at: string }[];
  tickets: { subject: string; status: string; category: string; at: string }[];
  notes: { id: string; body: string; at: string; author: string }[];
};
const PAYMENT_LABEL: Record<string, string> = {
  pix_online: "Pix no app", cartao_online: "Cartão no app", dinheiro_entrega: "Dinheiro na entrega",
  cartao_entrega: "Cartão na entrega", pix_loja: "Pix direto na loja",
};

function CustomerDetail({ c, onClose }: { c: Customer; onClose: () => void }) {
  const { city, isAdmin } = useCity();
  const [tab, setTab] = useState<"resumo" | "pedidos" | "anotacoes">("resumo");
  const [file, setFile] = useState<CustomerFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [orders, setOrders] = useState<{ id: string; number: number; status: string; total_cents: number; created_at: string; stores: { name: string } | null }[] | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const load = () => {
    getSupabase().rpc("city_customer_detail", { city: city.id, customer: c.id }).then(({ data, error }) => {
      if (error) setFileError(error.message); else setFile(data as unknown as CustomerFile);
    });
  };
  useEffect(load, [c.id, city.id]);
  useEffect(() => {
    getSupabase().from("orders").select("id, number, status, total_cents, created_at, stores(name)").eq("customer_id", c.id).eq("city_id", city.id)
      .order("created_at", { ascending: false }).limit(30).then(({ data }) => setOrders((data ?? []) as never));
  }, [c.id, city.id]);

  const addNote = async () => {
    if (!note.trim()) return;
    setSaving(true);
    const { error } = await getSupabase().rpc("city_customer_note", { city: city.id, customer: c.id, body: note });
    setSaving(false);
    if (error) { setFileError(error.message); return; }
    setNote("");
    load();
  };
  const removeNote = async (id: string) => {
    const { error } = await getSupabase().rpc("city_customer_note_delete", { note: id });
    if (error) setFileError(error.message); else load();
  };

  const st = file?.stats;
  return (
    <>
      <div className="row"><h2 className="h1">{cleanName(c.full_name)}</h2><button className="btn sm" onClick={onClose}>Fechar</button></div>
      <p className="muted">
        Cliente desde {dateBR(c.created_at)}
        {file ? <> · {file.terms_ok ? <>aceitou os termos{file.terms_accepted_at ? ` em ${dateBR(file.terms_accepted_at)}` : ""}</> : <strong>ainda não aceitou os termos</strong>}</> : null}
      </p>
      <div className="tabs">
        <button className={tab === "resumo" ? "on" : ""} onClick={() => setTab("resumo")}>Resumo</button>
        <button className={tab === "pedidos" ? "on" : ""} onClick={() => setTab("pedidos")}>Pedidos</button>
        <button className={tab === "anotacoes" ? "on" : ""} onClick={() => setTab("anotacoes")}>
          Anotações{file && file.notes.length ? <span className="count">{file.notes.length}</span> : null}
        </button>
      </div>
      {fileError ? <p className="error">{fileError}</p> : null}

      {tab === "resumo" ? (
        !file || !st ? <Loading kind="table" label="Carregando a ficha…" /> : (
          <>
            <div className="kpis">
              <div className="card kpi"><p>Total gasto</p><strong>{brl(st.spent_cents)}</strong><p>{st.delivered} pedidos entregues</p></div>
              <div className="card kpi"><p>Ticket médio</p><strong>{brl(st.avg_cents)}</strong><p><span className="muted">por pedido entregue</span></p></div>
              <div className="card kpi"><p>Cancelados</p><strong>{st.cancelled}</strong><p><span className="muted">{st.pickup} retiradas na loja</span></p></div>
              <div className="card kpi"><p>Cashback</p><strong>{brl(file.balance_cents)}</strong><p><span className="muted">saldo para usar</span></p></div>
            </div>
            <section className="card stack">
              <h2>Contato</h2>
              <PrivatePhone key={c.id} masked={file.phone} person={c.id} whatsappLabel="Chamar no WhatsApp" />
              <p>E-mail: {file.email ?? <span className="muted">não informado</span>}
                {file.email ? <span className="muted"> · {file.marketing_email ? "aceita receber promoções" : "não quer promoções"}</span> : null}</p>
              {isAdmin ? <ChangePhone person={c.id} name={cleanName(c.full_name)} /> : null}
            </section>
            <CustomerCodeRule cityId={city.id} customerId={c.id} />
            <section className="card stack">
              <h2>Endereços</h2>
              {file.addresses.length === 0 ? <p className="muted empty-note">Nenhum endereço salvo nesta cidade.</p> : (
                <ul className="people">
                  {file.addresses.map((a, i) => (
                    <li key={i}><span className="grow"><strong>{a.label || "Endereço"}</strong> · {a.street}{a.number ? `, ${a.number}` : ""}{a.neighborhood ? ` · ${a.neighborhood}` : ""}
                      <div className="muted small-up">{[a.complement, a.reference].filter(Boolean).join(" · ") || "sem complemento"}</div></span>
                      <span className="tag" data-tone={a.has_pin ? "ok" : "warn"}>{a.has_pin ? "com ponto no mapa" : "sem ponto no mapa"}</span></li>
                  ))}
                </ul>
              )}
            </section>
            <section className="card stack">
              <h2>Como compra</h2>
              <p>Primeiro pedido: {st.first_at ? dateBR(st.first_at) : "—"} · Último: {st.last_at ? dateBR(st.last_at) : "—"}</p>
              <p>Lojas que mais pede: {file.top_stores.length ? file.top_stores.map((s) => `${s.name} (${s.count})`).join(", ") : <span className="muted">ainda nenhuma</span>}</p>
              {file.favorites.length ? <p>Favoritas: {file.favorites.join(", ")}</p> : null}
              <p>Pagamento: {file.payments.length ? file.payments.map((p) => `${PAYMENT_LABEL[p.method] ?? p.method} (${p.count})`).join(", ") : <span className="muted">—</span>}</p>
              <p>Cupons usados: {st.coupons_used} · Descontos: {brl(st.discount_cents)} · Cashback usado: {brl(st.cashback_used_cents)}</p>
              <p>Indicação: {file.referred_by ? `entrou indicado por ${cleanName(file.referred_by)}` : "não veio por indicação"} · indicou {file.friends_referred}</p>
            </section>
            <section className="card stack">
              <h2>Avaliações que deu</h2>
              {file.reviews.length === 0 ? <p className="muted empty-note">Ainda não avaliou.</p> : (
                <ul className="people">
                  {file.reviews.map((r, i) => (
                    <li key={i}><span className="grow"><strong>{r.store}</strong> · {dateBR(r.at)}<div className="muted small-up">{r.comment || "sem comentário"}</div></span>
                      <Stars n={r.store_rating} /></li>
                  ))}
                </ul>
              )}
            </section>
            <section className="card stack">
              <h2>Chamados no suporte</h2>
              {file.tickets.length === 0 ? <p className="muted empty-note">Nenhum chamado.</p> : (
                <ul className="people">
                  {file.tickets.map((t, i) => (
                    <li key={i}><span className="grow"><strong>{t.subject}</strong><div className="muted small-up">{dateBR(t.at)}</div></span><span className="tag">{t.status}</span></li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )
      ) : null}

      {tab === "pedidos" ? (
        <section className="card stack">
          <h2>Últimos pedidos</h2>
          {!orders ? <Loading rows={2} /> : orders.length === 0 ? <p>Ainda não fez pedido.</p> : (
            <ul className="people">
              {orders.map((o) => {
                const s = statusInfo(o.status);
                return (
                  <li key={o.id}><span className="grow"><strong>#{o.number}</strong> · {o.stores?.name ?? "Loja"}<div className="muted small-up">{dateBR(o.created_at)}</div></span>
                    <span className="tag st-tag" style={{ ["--st" as string]: s.fg }}>{s.label}</span><strong>{brl(o.total_cents)}</strong></li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}

      {tab === "anotacoes" ? (
        <section className="card stack">
          <h2>Anotações da central</h2>
          <p className="muted">Só a equipe da cidade vê. O cliente e a loja não veem.</p>
          <textarea className="input" rows={3} maxLength={500} placeholder="Ex.: prefere que liguem antes de entregar" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Nova anotação" />
          <div className="row-left"><button className="btn primary sm" disabled={saving || !note.trim()} onClick={addNote}>{saving ? "Salvando…" : "Salvar anotação"}</button></div>
          {!file ? null : file.notes.length === 0 ? <p className="muted empty-note">Nenhuma anotação ainda.</p> : (
            <ul className="people">
              {file.notes.map((n) => (
                <li key={n.id}><span className="grow">{n.body}<div className="muted small-up">{cleanName(n.author)} · {dateBR(n.at)}</div></span>
                  <button className="btn sm" onClick={() => removeNote(n.id)}>Apagar</button></li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Taxas e regras
// ---------------------------------------------------------------------------
type Hood = { id: string; name: string; delivery_fee_cents: number; free_delivery_eligible: boolean };
type StoreFee = { id: string; name: string; commission_bp: number; launched_commission_bp: number | null; unattended_fee_cents: number; payout_frequency: string; status: string; free_delivery_paid_by: string; free_delivery_above_cents: number | null };
const FREQUENCY: Record<string, string> = { semanal: "Semanal", quinzenal: "Quinzenal", mensal: "Mensal" };
type Holiday = { id: string; day: string; name: string; block: HolidayBlock };
const RULES: { key: string; label: string; hint: string; fallback: number; money?: boolean }[] = [
  { key: "accept_minutes", label: "Minutos para a loja aceitar", hint: "Passou disso, a central recebe um alerta (o pedido ainda não cai)", fallback: 3 },
  { key: "auto_cancel_minutes", label: "O aceite trava depois de (min)", hint: "De 3 a 30. Passou, a loja não aceita mais; a loja ainda pode perguntar ao cliente se ele quer. Sem pergunta, cancela e o dinheiro volta", fallback: 6 },
  { key: "reconfirm_ask_minutes", label: "Depois do tempo, minutos para a loja perguntar ao cliente", hint: "De 1 a 10. Sem pergunta nesse prazo, o pedido cancela (ou o sistema pergunta sozinho, se \"Perguntar ao cliente\" estiver em Sozinho nas Ferramentas do pico)", fallback: 2 },
  { key: "reconfirm_answer_minutes", label: "Minutos para o cliente responder se ainda quer", hint: "De 2 a 15. Sem resposta, o pedido cancela e o dinheiro volta", fallback: 5 },
  { key: "cash_limit_cents", label: "Entregador: limite de dinheiro na mão (R$)", hint: "Passou disso, ele deixa de receber pedidos em dinheiro até acertar. 0 desliga", fallback: 30000, money: true },
  { key: "defense_days", label: "Entregador: dias para a defesa (1 a 15)", hint: "Prazo para o entregador se defender num caso de bloqueio, antes do franqueado decidir", fallback: 3 },
  { key: "delivery_photo", label: "Foto na entrega de comida (0, 1 ou 2)", hint: "1: só quando o pedido não pede código ou o cliente não atende. 2: em toda entrega. 0 desliga", fallback: 1 },
  { key: "courier_late_minutes", label: "Motoboy não chegou: minutos de espera", hint: "Pedido pronto há esse tempo sem entregador: a loja pode avisar a central", fallback: 20 },
  { key: "watch_prep_warn_pct", label: "Atenção: preparo fica amarelo em (%)", hint: "Porcentagem do prazo de preparo da loja. Passou do prazo, fica vermelho", fallback: 80 },
  { key: "watch_ready_warn", label: "Atenção: pronto esperando coleta, amarelo (min)", hint: "Pedido pronto e o entregador ainda não pegou", fallback: 5 },
  { key: "watch_ready_late", label: "Atenção: pronto esperando coleta, vermelho (min)", hint: "Pedido pronto e o entregador ainda não pegou", fallback: 10 },
  { key: "watch_pickup_warn", label: "Atenção: entregador indo buscar, amarelo (min)", hint: "Aceitou o pedido e ainda não chegou na loja", fallback: 10 },
  { key: "watch_pickup_late", label: "Atenção: entregador indo buscar, vermelho (min)", hint: "Aceitou o pedido e ainda não chegou na loja", fallback: 20 },
  { key: "watch_route_warn", label: "Atenção: em rota, amarelo (min)", hint: "Entregador com o pedido, a caminho do cliente", fallback: 25 },
  { key: "watch_route_late", label: "Atenção: em rota, vermelho (min)", hint: "Entregador com o pedido, a caminho do cliente", fallback: 40 },
  { key: "watch_gps_minutes", label: "Atenção: GPS sem sinal (min)", hint: "Entregador com pedido sem mandar a localização há esse tempo", fallback: 5 },
  { key: "partner_base_cents", label: "Entregador: valor base (R$)", hint: "Pago por entrega até a distância base", fallback: 500, money: true },
  { key: "partner_base_km", label: "Entregador: distância base (km)", hint: "Até aqui vale só o valor base", fallback: 3 },
  { key: "partner_per_km_cents", label: "Entregador: por km a mais (R$)", hint: "Somado a cada km além da base", fallback: 100, money: true },
  { key: "partner_max_orders", label: "Entregas ao mesmo tempo (1 a 5)", hint: "Quantos pedidos o entregador leva de uma vez fora do pico. Com esse número, a oferta passa ao próximo", fallback: 2 },
  { key: "partner_max_orders_peak", label: "Entregas ao mesmo tempo no pico (1 a 5)", hint: "Vale nos horários de pico da cidade (menu Horários de pico)", fallback: 3 },
  { key: "dispatch_lead_minutes", label: "Chamar o entregador: minutos antes de ficar pronto", hint: "Só quando \"Quando chamar o entregador\" está em \"Antes de ficar pronto\"", fallback: 10 },
  { key: "kitchen_full_orders", label: "Cozinha cheia: pedidos na cozinha", hint: "Com esse número de pedidos aceitos e em preparo, a cidade segura a loja. Volta ao normal na metade", fallback: 8 },
  { key: "kitchen_full_extra_minutes", label: "Cozinha cheia: minutos a mais no prazo", hint: "10, 20 ou 30. Usado quando a cozinha cheia está em \"Prazo maior\"", fallback: 10 },
  { key: "kitchen_full_pause_minutes", label: "Cozinha cheia: minutos de pausa", hint: "De 5 a 60. Usado quando a cozinha cheia está em \"Pausar a loja\"", fallback: 10 },
  { key: "busy_extra_minutes", label: "Movimento alto: minutos a mais para o cliente", hint: "Somados ao prazo que o cliente vê quando faltam entregadores. A central pode desligar na hora", fallback: 10 },
  { key: "busy_min_waiting", label: "Movimento alto: pedidos esperando entregador", hint: "Liga sozinho com esse número de pedidos esperando e nenhum entregador livre para todos", fallback: 3 },
  { key: "dispatch_start_radius_km", label: "Raio inicial da oferta (km)", hint: "Começa pelos entregadores mais perto", fallback: 2 },
  { key: "dispatch_radius_km", label: "Raio máximo da oferta (km)", hint: "Até onde a busca cresce", fallback: 5 },
  { key: "offer_seconds", label: "Segundos para o entregador aceitar", hint: "Tempo que a oferta fica na tela dele antes de passar ao próximo", fallback: 30 },
  { key: "dispatch_step_seconds", label: "Segundos para aumentar o raio", hint: "De quanto em quanto tempo a busca cresce quando ninguém aceita", fallback: 30 },
  { key: "dispatch_radius_step_km", label: "Quanto o raio aumenta (km)", hint: "Somado ao raio a cada passo, até o raio máximo", fallback: 1 },
  { key: "dispatch_bonus_cents", label: "Bônus quando ninguém aceita (R$)", hint: "Somado à oferta quando ninguém aceita, pago pela operação. Não vale para quem já recusou ou deixou passar aquele pedido", fallback: 200, money: true },
  { key: "dispatch_bonus_rounds", label: "Rodadas sem aceite para o bônus subir", hint: "A cada tantas rodadas em que ninguém aceita, o bônus é somado ao pedido, no máximo 3 vezes", fallback: 3 },
  { key: "decline_cooldown_min", label: "Minutos sem receber de novo o que recusou (0 a 60)", hint: "Quem recusa fica esse tempo sem receber o mesmo pedido, corrida ou encomenda. No pedido recusado, também não ganha o bônus de quando ninguém aceita. 0 tira a espera", fallback: 5 },
  { key: "dispatch_free_first_m", label: "Entregador livre perto da loja primeiro (m, 0 a 3000)", hint: "Quem está sem entrega até essa distância da loja recebe antes de juntar pedido em quem já tem entrega. Divide melhor as entregas no pico. 0 desliga", fallback: 500 },
  { key: "group_store_m", label: "Juntar 2 pedidos: distância entre as lojas (m)", hint: "Lojas até essa distância uma da outra podem ir na mesma viagem", fallback: 300 },
  { key: "group_dest_m", label: "Juntar 2 pedidos: distância entre as entregas (m)", hint: "Entregas até essa distância uma da outra (ou no mesmo bairro) podem ir juntas", fallback: 1500 },
  { key: "referral_reward_cents", label: "Indique e ganhe: quem indicou ganha (R$)", hint: "Crédito na carteira depois do primeiro pedido entregue do amigo", fallback: 1000, money: true },
  { key: "referral_friend_cents", label: "Indique e ganhe: o amigo ganha (R$)", hint: "Crédito de boas-vindas para quem entra com o código", fallback: 1000, money: true },
  { key: "launch_daily_limit", label: "Pedido lançado pela loja: limite por dia", hint: "Quantos pedidos de telefone ou WhatsApp cada loja pode lançar por dia. 0 é sem limite. A central lança sem limite", fallback: 0 },
  { key: "launch_max_cents", label: "Pedido lançado pela loja: valor máximo (R$)", hint: "Maior valor de um pedido lançado pela loja. 0 é sem limite da cidade", fallback: 0, money: true },
];

export function FeesPage() {
  const { city, isAdmin } = useCity();
  const [tab, setTab] = useState<"bairros" | "horario" | "chuva" | "comissoes" | "regras" | "feriados">("bairros");
  const [hoods, setHoods] = useState<Hood[] | null>(null);
  const [stores, setStores] = useState<StoreFee[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [rules, setRules] = useState<Record<string, unknown>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [version, setVersion] = useState(0);
  const [newHood, setNewHood] = useState<{ name: string; fee: number | null }>({ name: "", fee: null });
  const [newHoliday, setNewHoliday] = useState<{ day: string; name: string; block: HolidayBlock }>({ day: "", name: "", block: "liberado" });
  const [groupLink, setGroupLink] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const db = getSupabase();
    Promise.all([
      db.from("neighborhoods").select("id, name, delivery_fee_cents, free_delivery_eligible").eq("city_id", city.id).order("name"),
      db.rpc("city_store_fees", { city: city.id }),
      db.from("holidays").select("id, day, name, block").eq("city_id", city.id).order("day"),
      db.from("cities").select("rules").eq("id", city.id).single(),
    ]).then(([h, s, f, c]) => {
      if (!active) return;
      setHoods((h.data ?? []) as Hood[]);
      setStores((s.data ?? []) as unknown as StoreFee[]);
      setHolidays((f.data ?? []) as Holiday[]);
      setRules(((c.data?.rules ?? {}) as Record<string, unknown>) ?? {});
    });
    return () => { active = false; };
  }, [city.id, version]);

  const done = (error: { message: string } | null, okText: string) => {
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: okText });
    setVersion((v) => v + 1);
  };
  const db = getSupabase();
  const saveHood = async (h: Hood, patch: Partial<Hood>) => done((await db.from("neighborhoods").update(patch).eq("id", h.id)).error, `${h.name} atualizado.`);
  const addHood = async () => {
    if (!newHood.name.trim()) return;
    const { error } = await db.from("neighborhoods").insert({ city_id: city.id, name: newHood.name.trim(), delivery_fee_cents: newHood.fee ?? 0 });
    if (!error) setNewHood({ name: "", fee: null });
    done(error?.code === "23505" ? { message: "Já existe um bairro com esse nome." } : error, "Bairro adicionado.");
  };
  const saveStore = async (s: StoreFee, patch: { commission_bp?: number; launched_commission_bp?: number | null; unattended_fee_cents?: number; payout_frequency?: string; free_delivery_paid_by?: string }) => done((await db.from("stores").update(patch).eq("id", s.id)).error, `Regras de ${s.name} atualizadas.`);
  const saveRule = async (key: string, value: number | string | null) => {
    const next = { ...rules };
    if (value == null) delete next[key]; else next[key] = value;
    done((await db.from("cities").update({ rules: next as never }).eq("id", city.id)).error, "Regra salva.");
  };
  const addHoliday = async () => {
    if (!newHoliday.day || !newHoliday.name.trim()) return;
    const { error } = await db.from("holidays").insert({ city_id: city.id, day: newHoliday.day, name: newHoliday.name.trim(), block: newHoliday.block });
    if (!error) setNewHoliday({ day: "", name: "", block: "liberado" });
    done(error?.code === "23505" ? { message: "Já existe um feriado nesse dia." } : error, "Feriado adicionado.");
  };

  if (!hoods) return <Loading kind="table" />;
  return (
    <>
      <div className="row">
        <div><p className="muted">{city.name} · valores de entrega, comissões e regras da operação</p><h1 className="h1">Taxas e regras</h1></div>
        <div className="seg">
          {([["bairros", "Bairros"], ["horario", "Bandeira 2"], ["chuva", "Chuva"], ["comissoes", "Comissões"], ["regras", "Regras"], ["feriados", "Feriados"]] as const).map(([k, label]) => (
            <button key={k} className={tab === k ? "on" : ""} onClick={() => { setTab(k); setMsg(null); }}>{label}</button>
          ))}
        </div>
      </div>
      {!isAdmin ? <p className="tip"><strong>Só para consulta</strong><span>Operador vê as taxas, mas só o franqueado altera.</span></p> : null}
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}

      {tab === "bairros" ? (
        <table className="table">
          <thead><tr><th>Bairro</th><th>Taxa de entrega (R$)</th><th>Entra no frete grátis das lojas?</th></tr></thead>
          <tbody>
            {hoods.map((h) => (
              <tr key={h.id}>
                <td><strong>{h.name}</strong></td>
                <td>{isAdmin ? <span className="input-wrap"><MoneyInput value={h.delivery_fee_cents} onChange={(v) => { if ((v ?? 0) !== h.delivery_fee_cents) void saveHood(h, { delivery_fee_cents: v ?? 0 }); }} label={`Taxa de ${h.name}`} /></span> : brl(h.delivery_fee_cents)}</td>
                <td><label className="check"><input type="checkbox" disabled={!isAdmin} checked={h.free_delivery_eligible} onChange={(e) => saveHood(h, { free_delivery_eligible: e.target.checked })} />{h.free_delivery_eligible ? "Sim" : "Não (bairro distante)"}</label></td>
              </tr>
            ))}
            {isAdmin ? (
              <tr>
                <td><input className="input" placeholder="Novo bairro" value={newHood.name} onChange={(e) => setNewHood({ ...newHood, name: e.target.value })} aria-label="Nome do novo bairro" /></td>
                <td><span className="input-wrap"><MoneyInput value={newHood.fee} onChange={(v) => setNewHood({ ...newHood, fee: v })} label="Taxa do novo bairro" /></span></td>
                <td><button className="btn sm primary" disabled={!newHood.name.trim()} onClick={addHood}>Adicionar bairro</button></td>
              </tr>
            ) : null}
          </tbody>
        </table>
      ) : null}

      {tab === "horario" ? <Surcharges cityId={city.id} isAdmin={isAdmin} /> : null}
      {tab === "chuva" ? <RainCard cityId={city.id} /> : null}

      {tab === "comissoes" ? (
        <>
          <p className="muted">Cada loja tem a comissão negociada por origem do pedido: app e lançado (telefone ou WhatsApp). Lançado em branco vale a mesma do app. A taxa “Não atendido” é cobrada da loja quando o entregador já buscou o pedido e a loja cancela. No frete grátis da loja, você escolhe quem paga a entrega: a loja (sai do repasse dela) ou a operação.</p>
          <table className="table">
            <thead><tr><th>Loja</th><th>App (%)</th><th>Lançado (%)</th><th>Não atendido (R$)</th><th>Frete grátis pago por</th><th>Repasse</th></tr></thead>
            <tbody>
              {stores.map((s) => (
                <tr key={s.id}>
                  <td><strong>{s.name}</strong>{s.status !== "ativa" ? <span className="muted"> · {s.status.replace("_", " ")}</span> : null}</td>
                  <td><PercentInput disabled={!isAdmin} value={s.commission_bp} label={`Comissão de ${s.name}`} onSave={(bp) => { if (bp != null && bp !== s.commission_bp) void saveStore(s, { commission_bp: bp }); }} /></td>
                  <td><PercentInput disabled={!isAdmin} value={s.launched_commission_bp} placeholder="igual ao app" label={`Comissão do lançado de ${s.name}`} onSave={(bp) => { if (bp !== s.launched_commission_bp) void saveStore(s, { launched_commission_bp: bp }); }} /></td>
                  <td>{isAdmin ? <span className="input-wrap"><MoneyInput value={s.unattended_fee_cents} onChange={(v) => { if ((v ?? 0) !== s.unattended_fee_cents) void saveStore(s, { unattended_fee_cents: v ?? 0 }); }} label={`Taxa Não atendido de ${s.name}`} /></span> : brl(s.unattended_fee_cents)}</td>
                  <td><select className="input" disabled={!isAdmin} value={s.free_delivery_paid_by} aria-label={`Quem paga o frete grátis de ${s.name}`} onChange={(e) => saveStore(s, { free_delivery_paid_by: e.target.value })}>
                    <option value="loja">Loja</option><option value="operacao">Operação</option>
                  </select><div className="muted small-up">{s.free_delivery_above_cents != null ? `acima de ${brl(s.free_delivery_above_cents)}` : "loja sem frete grátis"}</div></td>
                  <td><select className="input" disabled={!isAdmin} value={s.payout_frequency} aria-label={`Prazo de repasse de ${s.name}`} onChange={(e) => saveStore(s, { payout_frequency: e.target.value })}>
                    {Object.entries(FREQUENCY).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                  </select></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      {tab === "regras" ? (
        <section className="card stack">
          <div className="row">
            <div><strong>Despacho automático</strong><div className="muted small-up">Oferece o pedido ao entregador mais perto, até o limite de entregas ao mesmo tempo (abaixo). Fica desligado fora do teste até a revisão trabalhista. Desligado, a central passa cada pedido na mão. Só a rede altera.</div></div>
            <label className="check"><input type="checkbox" checked={Number(rules.auto_dispatch ?? 0) === 1} onChange={(e) => saveRule("auto_dispatch", e.target.checked ? 1 : null)} aria-label="Despacho automático" />{Number(rules.auto_dispatch ?? 0) === 1 ? "Ligado" : "Desligado"}</label>
          </div>
          <div className="row">
            <div><strong>Quando chamar o entregador</strong><div className="muted small-up">Na simulação de pico, chamar quando fica pronto evitou entregador parado na porta da loja e baixou os avisos da central. &quot;Pedir pressa&quot; chama na hora. · padrão: quando fica pronto</div></div>
            <select className="input" disabled={!isAdmin} value={String(rules.dispatch_when ?? "pronto")} aria-label="Quando chamar o entregador" onChange={(e) => saveRule("dispatch_when", e.target.value === "pronto" ? null : e.target.value)}>
              <option value="pronto">Quando a loja marca pronto</option>
              <option value="antes">Antes de ficar pronto</option>
              <option value="aceite">Logo que a loja aceita</option>
            </select>
          </div>
          <div className="row">
            <div><strong>Encomendas no pico</strong><div className="muted small-up">No horário de pico ou com movimento alto, a encomenda só vai para entregador sem nenhuma entrega, para não atrasar a comida. Pode demorar mais. · padrão: só entregador livre</div></div>
            <select className="input" disabled={!isAdmin} value={String(rules.parcel_peak_mode ?? "livre")} aria-label="Encomendas no pico" onChange={(e) => saveRule("parcel_peak_mode", e.target.value === "livre" ? null : e.target.value)}>
              <option value="livre">Só para entregador livre</option>
              <option value="junto">Junto com a comida</option>
            </select>
          </div>
          <div className="row">
            <div><strong>Cozinha cheia</strong><div className="muted small-up">O que a cidade faz sozinha quando uma loja passa do número de pedidos na cozinha (regra abaixo). A loja vê o aviso. · padrão: prazo maior</div></div>
            <select className="input" disabled={!isAdmin} value={String(rules.kitchen_full_mode ?? "prazo")} aria-label="Cozinha cheia" onChange={(e) => saveRule("kitchen_full_mode", e.target.value === "prazo" ? null : e.target.value)}>
              <option value="prazo">Prazo maior (loja continua aberta)</option>
              <option value="pausa">Pausar a loja por alguns minutos</option>
              <option value="nada">Não fazer nada (a loja decide)</option>
            </select>
          </div>
          <div className="row">
            <div><strong>Gateway de pagamento</strong><div className="muted small-up">Por onde passam o Pix e o cartão pagos no app nesta cidade. Todo o valor entra na conta da operação e a loja recebe no repasse. Vale para os pedidos novos. O franqueado e a rede alteram (também na aba Pagamentos).</div></div>
            <select className="input" value={rules.payment_gateway === "mercado_pago" ? "mercado_pago" : "asaas"} aria-label="Gateway de pagamento" onChange={(e) => saveRule("payment_gateway", e.target.value === "asaas" ? null : e.target.value)}>
              <option value="asaas">Asaas</option>
              <option value="mercado_pago">Mercado Pago</option>
            </select>
          </div>
          <div className="row">
            <div><strong>Royalties da cidade (%)</strong><div className="muted small-up">Percentual do valor vendido na cidade que vai para a rede a cada mês. Só a rede altera · padrão: 1</div></div>
            <span className="input-wrap"><NumberInput value={rules.royalty_bp == null ? null : Number(rules.royalty_bp) / 100} placeholder="1" label="Royalties da cidade (%)" onSave={(v) => { const bp = v == null ? null : Math.round(v * 100); if (bp !== (rules.royalty_bp == null ? null : Number(rules.royalty_bp))) void saveRule("royalty_bp", bp); }} /></span>
          </div>
          <div className="row">
            <div><strong>Dia de vencimento dos royalties</strong><div className="muted small-up">Os royalties de um mês vencem neste dia do mês seguinte (de 1 a 28). Só a rede altera · padrão: 10</div></div>
            <span className="input-wrap"><NumberInput value={rules.royalty_due_day == null ? null : Number(rules.royalty_due_day)} placeholder="10" label="Dia de vencimento dos royalties" onSave={(v) => { if (v !== (rules.royalty_due_day == null ? null : Number(rules.royalty_due_day))) void saveRule("royalty_due_day", v); }} /></span>
          </div>
          {RULES.map((r) => {
            const cur = rules[r.key] == null ? null : Number(rules[r.key]);
            return (
              <div key={r.key} className="row">
                <div><strong>{r.label}</strong><div className="muted small-up">{r.hint} · padrão: {r.money ? brl(r.fallback) : r.fallback}</div></div>
                <span className="input-wrap">
                  {r.money
                    ? <MoneyInput value={cur} placeholder={(r.fallback / 100).toFixed(2).replace(".", ",")} onChange={(v) => { if (isAdmin && v !== cur) void saveRule(r.key, v); }} label={r.label} />
                    : <NumberInput disabled={!isAdmin} value={cur} placeholder={String(r.fallback)} label={r.label} onSave={(v) => { if (v !== cur) void saveRule(r.key, v); }} />}
                </span>
              </div>
            );
          })}
          <div className="row">
            <div><strong>Grupo de WhatsApp da cidade</strong><div className="muted small-up">Link do grupo de promoções (chat.whatsapp.com). Aparece no app do cliente, no menu, com o botão &quot;Entrar no grupo&quot;. Vazio, o botão some.</div></div>
            <span className="input-wrap row-left">
              <input className="input" disabled={!isAdmin} aria-label="Link do grupo de WhatsApp" placeholder="https://chat.whatsapp.com/…"
                value={groupLink ?? String(rules.whatsapp_group_url ?? "")} onChange={(e) => setGroupLink(e.target.value)} />
              {isAdmin && groupLink !== null ? (
                <button className="btn sm primary" onClick={() => {
                  const v = groupLink.trim() ? whatsappGroupLink(groupLink) : null;
                  if (groupLink.trim() && !v) return setMsg({ ok: false, text: "Cole o link de convite do grupo, que começa com https://chat.whatsapp.com/." });
                  setGroupLink(null);
                  void saveRule("whatsapp_group_url", v);
                }}>Salvar</button>
              ) : null}
            </span>
          </div>
          <DailySummaryCard cityId={city.id} enabled={Number(rules.daily_summary_enabled ?? 0) === 1} canEdit={isAdmin}
            onToggle={(on) => void saveRule("daily_summary_enabled", on ? 1 : null)} />
          <AssistantCard cityId={city.id} enabled={Number(rules.ai_assistant_enabled ?? 0) === 1} canEdit={isAdmin}
            onToggle={(on) => void saveRule("ai_assistant_enabled", on ? 1 : null)} />
          <CopilotCard enabled={Number(rules.ai_copilot_enabled ?? 0) === 1} canEdit={isAdmin}
            onToggle={(on) => void saveRule("ai_copilot_enabled", on ? 1 : null)} />
          <StoreAiCard enabled={Number(rules.ai_store_enabled ?? 0) === 1} canEdit={isAdmin}
            onToggle={(on) => void saveRule("ai_store_enabled", on ? 1 : null)} />
          <PartnerAssistantCard enabled={Number(rules.ai_partner_assistant_enabled ?? 0) === 1} canEdit={isAdmin}
            onToggle={(on) => void saveRule("ai_partner_assistant_enabled", on ? 1 : null)} />
          <WhatsAppOrderCard enabled={Number(rules.ai_whatsapp_enabled ?? 0) === 1} canEdit={isAdmin}
            onToggle={(on) => void saveRule("ai_whatsapp_enabled", on ? 1 : null)} />
          <WeekAiToggleCard enabled={Number(rules.ai_report_enabled ?? 0) === 1} canEdit={isAdmin}
            onToggle={(on) => void saveRule("ai_report_enabled", on ? 1 : null)} />
        </section>
      ) : null}

      {tab === "feriados" ? (
        <>
        <p className="muted small-up">O tipo de bloqueio vale no dia todo, no horário da cidade. {HOLIDAY_BLOCKS.map((b) => `${b.label}: ${b.hint}`).join(" ")}</p>
        <table className="table">
          <thead><tr><th>Dia</th><th>Feriado</th><th>O que bloqueia</th><th /></tr></thead>
          <tbody>
            {holidays.length === 0 ? <tr><td colSpan={4} className="muted td-empty">Nenhum feriado cadastrado.</td></tr> : null}
            {holidays.map((h) => (
              <tr key={h.id}><td>{dateBR(`${h.day}T12:00:00Z`)}</td><td>{h.name}</td>
                <td>
                  <select className="input" value={h.block} disabled={!isAdmin} aria-label={`O que o feriado ${h.name} bloqueia`}
                    onChange={async (e) => done((await db.from("holidays").update({ block: e.target.value }).eq("id", h.id)).error, `${h.name} atualizado.`)}>
                    {HOLIDAY_BLOCKS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
                  </select>
                </td>
                <td className="num">{isAdmin ? <button className="btn sm danger" onClick={async () => done((await db.from("holidays").delete().eq("id", h.id)).error, "Feriado removido.")}>Remover</button> : null}</td></tr>
            ))}
            {isAdmin ? (
              <tr>
                <td><input className="input" type="date" value={newHoliday.day} onChange={(e) => setNewHoliday({ ...newHoliday, day: e.target.value })} aria-label="Dia do feriado" /></td>
                <td><input className="input" placeholder="Nome do feriado" value={newHoliday.name} onChange={(e) => setNewHoliday({ ...newHoliday, name: e.target.value })} aria-label="Nome do feriado" /></td>
                <td>
                  <select className="input" value={newHoliday.block} aria-label="O que o feriado novo bloqueia" onChange={(e) => setNewHoliday({ ...newHoliday, block: e.target.value as HolidayBlock })}>
                    {HOLIDAY_BLOCKS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
                  </select>
                </td>
                <td className="num"><button className="btn sm primary" disabled={!newHoliday.day || !newHoliday.name.trim()} onClick={addHoliday}>Adicionar</button></td>
              </tr>
            ) : null}
          </tbody>
        </table>
        </>
      ) : null}
    </>
  );
}

function PercentInput({ value, onSave, placeholder, disabled, label }: { value: number | null; onSave: (bp: number | null) => void; placeholder?: string; disabled?: boolean; label: string }) {
  const [text, setText] = useState(pct(value));
  const [last, setLast] = useState(value);
  if (value !== last) { setLast(value); setText(pct(value)); }
  return <input className="input" inputMode="decimal" aria-label={label} disabled={disabled} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)}
    onBlur={() => { const bp = toBp(text); if (bp != null && (bp < 0 || bp > 10000)) return setText(pct(value)); onSave(bp); }} />;
}
function NumberInput({ value, onSave, placeholder, disabled, label }: { value: number | null; onSave: (v: number | null) => void; placeholder?: string; disabled?: boolean; label: string }) {
  const [text, setText] = useState(value == null ? "" : String(value));
  const [last, setLast] = useState(value);
  if (value !== last) { setLast(value); setText(value == null ? "" : String(value)); }
  return <input className="input" inputMode="decimal" aria-label={label} disabled={disabled} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)}
    onBlur={() => { const n = Number(text.replace(",", ".")); onSave(text.trim() === "" || Number.isNaN(n) || n < 0 ? null : n); }} />;
}

// ---------------------------------------------------------------------------
// Avaliações da cidade (moderação)
// ---------------------------------------------------------------------------
type CityReview = { id: string; store_rating: number | null; partner_rating: number | null; comment: string | null; store_reply: string | null; hidden: boolean; created_at: string; stores: { name: string } | null; orders: { number: number } | null };

// Avaliações aparecem 20 por vez (antes a tela passava de 18.000 px)
const PAGE = 20;

export function CityReviewsPage() {
  const { city } = useCity();
  const [rows, setRows] = useState<CityReview[] | null>(null);
  const [only, setOnly] = useState<"todas" | "baixas" | "escondidas">("todas");
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  const [days, setDays] = useState<7 | 30 | 90 | 0>(30);
  const [now] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    getSupabase().from("reviews").select("id, store_rating, partner_rating, comment, store_reply, hidden, created_at, stores(name), orders(number)")
      .eq("city_id", city.id).order("created_at", { ascending: false }).limit(200)
      .then(({ data, error: err }) => { if (active) { if (err) setError(err.message); setRows((data ?? []) as unknown as CityReview[]); } });
    return () => { active = false; };
  }, [city.id, version]);

  const toggle = async (r: CityReview) => {
    const { error: err } = await getSupabase().from("reviews").update({ hidden: !r.hidden }).eq("id", r.id);
    if (err) setError(err.message);
    setVersion((v) => v + 1);
  };
  const list = (rows ?? []).filter((r) => !days || now - new Date(r.created_at).getTime() <= days * 86400000).filter((r) => (only === "baixas" ? (r.store_rating ?? 5) <= 2 || (r.partner_rating ?? 5) <= 2 : only === "escondidas" ? r.hidden : true));
  return (
    <>
      <div className="row">
        <div><p className="muted">{city.name} · o que os clientes falaram de lojas e entregadores</p><h1 className="h1">Avaliações</h1></div>
        <div className="seg" aria-label="Período">
          {([[7, "7 dias"], [30, "30 dias"], [90, "90 dias"], [0, "Todas"]] as const).map(([k, label]) => (
            <button key={k} className={days === k ? "on" : ""} aria-pressed={days === k} onClick={() => { setDays(k); setLimit(PAGE); }}>{label}</button>
          ))}
        </div>
      </div>
      <div className="row-left">
        <div className="seg" aria-label="Quais avaliações">
          {([["todas", "Todas"], ["baixas", "Notas baixas"], ["escondidas", "Escondidas"]] as const).map(([k, label]) => (
            <button key={k} className={only === k ? "on" : ""} aria-pressed={only === k} onClick={() => { setOnly(k); setLimit(PAGE); }}>{label}</button>
          ))}
        </div>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {!rows ? <Loading kind="table" /> : (
        <section className="card">
          {list.length === 0 ? <p className="empty-note">Nenhuma avaliação neste período e filtro.</p> : null}
          {list.slice(0, limit).map((r) => (
            <div key={r.id} className="review">
              <div className="row">
                <div className="row-left"><strong>{r.stores?.name ?? "Loja"}</strong><Stars n={r.store_rating} />
                  {r.partner_rating != null ? <span className="muted">entregador: {r.partner_rating}/5</span> : null}
                  <span className="muted">Pedido #{r.orders?.number ?? "—"} · {dateBR(r.created_at)}</span>
                  {r.hidden ? <span className="sla warn">escondida</span> : null}</div>
                <RowMenu label={`Ações da avaliação do pedido #${r.orders?.number ?? ""}`} items={[{ label: r.hidden ? "Mostrar de novo no app" : "Esconder do app", onClick: () => void toggle(r) }]} />
              </div>
              {r.comment ? <div>{r.comment}</div> : <div className="muted">Sem comentário.</div>}
              {r.store_reply ? <div className="reply"><strong>Resposta da loja:</strong> {r.store_reply}</div> : null}
            </div>
          ))}
          <ShowMore shown={Math.min(limit, list.length)} total={list.length} onMore={() => setLimit((n) => n + PAGE)} />
        </section>
      )}
    </>
  );
}
