"use client";

// Cupons e avisos: cupons da cidade, banners da vitrine, campanhas automáticas (push, WhatsApp e e-mail),
// cashback por loja e indique e ganhe. Só o franqueado altera; o operador só olha.
import { Loading } from "@/components/ui";
import { useEffect, useState } from "react";
import { couponCostPreview, MESSAGE_TEMPLATES, needsCoupon, TRIGGERS_WITH_STORE, unknownVariables, cleanCouponExtraRules, couponExtraRulesText, type CouponExtraRules, couponDefaultValidTo } from "@app/shared";
import { CouponExtraFields } from "@/components/pedidos/coupon-extra-fields";
import { getSupabase } from "@/lib/supabase";
import { brl, useCity } from "./city-context";

type Coupon = {
  id: string; code: string; title: string | null; type: "valor" | "percentual" | "frete_gratis"; value: number;
  rules: { min_order_cents?: number; max_discount_cents?: number; first_order_only?: boolean; per_customer_limit?: number; show_in_app?: boolean } & CouponExtraRules;
  valid_from: string | null; valid_to: string | null; usage_limit: number | null; active: boolean; store_id: string | null; store_name: string | null;
  uses: number; discount_cents: number; discount_store_cents: number; sales_cents: number; store_share_bp: number;
};
type Banner = {
  id: string; title: string | null; subtitle: string | null; cta_label: string | null; image_url: string | null; store_id: string | null;
  store_name: string | null; coupon_code: string | null; starts_at: string | null; ends_at: string | null; position: number; active: boolean;
};
type Stats = { sent: number; opened: number; orders: number };
type LinkKind = "auto" | "inicio" | "loja" | "promocoes" | "sacola" | "carteira";
type AudienceKind = "todos" | "ja_pediu" | "nunca_pediu" | "pediu_loja" | "bairro";
type Campaign = {
  id: string; title: string | null; trigger: Trigger; channel: "push" | "whatsapp" | "email"; message: string; coupon_id: string | null;
  coupon_code: string | null; schedule: { minutes?: number; days?: number; weekdays?: number[]; hour?: number; segment_id?: string }; active: boolean;
  last_run_at: string | null; sent_30d: number; pending: number; orders_48h: number;
  // Vêm de city_message_extras (notificações: título, foto, toque, público, segundo texto e resultado)
  push_title?: string | null; image_url?: string | null; link?: { kind?: LinkKind; store_id?: string }; audience?: { kind?: AudienceKind; store_id?: string; neighborhood_id?: string };
  message_b?: string | null; stats?: Stats; stats_a?: Stats | null; stats_b?: Stats | null;
};
type Extras = {
  rules: { week_cap: number; quiet_start: number; quiet_end: number };
  campaigns: Record<string, Partial<Campaign>>;
  neighborhoods: { id: string; name: string }[]; segments: { id: string; name: string; icon: string | null }[]; with_app: number;
};
type Trigger = "manual" | "carrinho" | "sumido" | "aniversario" | "chuva" | "dia_fraco"
  | "favorita_abriu" | "cupom_vencendo" | "hora_de_sempre" | "boas_vindas" | "repor" | "loja_nova";
type Marketing = {
  coupons: Coupon[]; banners: Banner[]; campaigns: Campaign[]; audience: number; audience_email: number; is_admin: boolean;
  stores: { id: string; name: string; cashback_bp: number }[];
  cashback: { given_30d: number; used_30d: number; open_balance: number };
  referral: { reward_cents: number; friend_cents: number; signups_30d: number; converted_30d: number };
};
type Tab = "cupons" | "banners" | "campanhas" | "cashback";

const TRIGGERS: Record<Trigger, { label: string; hint: string }> = {
  carrinho: { label: "Carrinho abandonado", hint: "Quem montou a sacola e não pediu. Sai uma vez por sacola." },
  sumido: { label: "Cliente sumido", hint: "Quem não pede há alguns dias. Uma vez a cada sumiço." },
  aniversario: { label: "Aniversário", hint: "No dia do aniversário, a partir das 9h (quem informou a data no app)." },
  chuva: { label: "Chuva", hint: "Quando você liga o adicional de chuva. Uma vez a cada chuva." },
  dia_fraco: { label: "Dia fraco", hint: "Nos dias e na hora que você escolher, uma vez por dia." },
  favorita_abriu: { label: "Loja favorita abriu", hint: "Quando uma loja que a pessoa favoritou abre. Uma vez por dia." },
  cupom_vencendo: { label: "Cupom vencendo", hint: "Quem tem cupom pessoal (roleta, indicação, \"volta\") que vence em 24 horas e não usou." },
  hora_de_sempre: { label: "Na hora de sempre", hint: "Uns 45 minutos antes da hora em que a pessoa costuma pedir (quem já pediu 3 vezes naquela hora). Uma vez por dia." },
  boas_vindas: { label: "Boas-vindas", hint: "Quem criou a conta e ainda não pediu. Para uma sequência, crie até 3 com dias diferentes (1, 3 e 6)." },
  repor: { label: "Hora de repor", hint: "Quem pediu numa loja do ramo escolhido (ex.: gás e água) há alguns dias. Uma vez por pedido." },
  loja_nova: { label: "Loja nova na cidade", hint: "Quando uma loja entra no app (até 3 dias depois) e está aberta. Uma vez por loja." },
  manual: { label: "Envio manual", hint: "Sai só quando você clicar em \"Enviar agora\"." },
};
const LINKS: Record<LinkKind, string> = {
  auto: "O que faz sentido para o momento", inicio: "O início do app", loja: "Uma loja", promocoes: "A aba Promoções",
  sacola: "A sacola", carteira: "Os cupons do cliente",
};
const AUDIENCES: Record<AudienceKind, string> = {
  todos: "Todos que aceitam", ja_pediu: "Quem já pediu", nunca_pediu: "Quem nunca pediu", pediu_loja: "Quem já pediu de uma loja", bairro: "Quem mora num bairro",
};
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
const WEEKDAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const COUPON_TYPE: Record<Coupon["type"], string> = { valor: "Valor fixo", percentual: "Porcentagem", frete_gratis: "Entrega grátis" };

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
const shortDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : null);
const couponValue = (c: Pick<Coupon, "type" | "value">) =>
  c.type === "valor" ? brl(c.value) : c.type === "percentual" ? `${(c.value / 100).toLocaleString("pt-BR")}%` : "Entrega grátis";

export function MarketingPage() {
  const { city } = useCity();
  const [data, setData] = useState<Marketing | null>(null);
  const [tab, setTab] = useState<Tab>("cupons");
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Padrão de cupom da rede: o cupom novo já abre preenchido assim
  const [defaults, setDefaults] = useState<{ store_share_bp?: number; valid_days?: number | null; min_order_cents?: number; usage_limit?: number | null }>({});
  useEffect(() => {
    getSupabase().rpc("coupon_defaults").then(({ data: d }) => { if (d && typeof d === "object") setDefaults(d as typeof defaults); });
  }, []);
  const [editing, setEditing] = useState<{ kind: "cupom"; item: Partial<Coupon> } | { kind: "banner"; item: Partial<Banner> } | { kind: "campanha"; item: Partial<Campaign> } | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_marketing", { city: city.id }).then(({ data: d, error: err }) => {
      if (!active) return;
      if (err) setError(err.message);
      else setData(d as unknown as Marketing);
    });
    return () => { active = false; };
  }, [city.id, version]);

  // Notificações: regras de envio, resultado por mensagem e listas do formulário
  const [extras, setExtras] = useState<Extras | null>(null);
  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_message_extras", { city: city.id }).then(({ data: d }) => { if (active && d) setExtras(d as unknown as Extras); });
    return () => { active = false; };
  }, [city.id, version]);

  if (!data) return error ? <p className="error">{error}</p> : <Loading kind="page" />;
  const campaigns = data.campaigns.map((c) => ({ ...c, ...(extras?.campaigns[c.id] ?? {}) }));
  const reload = () => setVersion((v) => v + 1);
  const admin = data.is_admin;
  const activeCoupons = data.coupons.filter((c) => c.active).length;
  const autoOn = data.campaigns.filter((c) => c.active && c.trigger !== "manual").length;

  return (
    <div className="mkt">
      <div className="row">
        <div>
          <p className="muted">{city.name} · {data.audience} {data.audience === 1 ? "cliente aceita" : "clientes aceitam"} receber novidades no celular · {data.audience_email} por e-mail</p>
          <h1 className="h1">Cupons e avisos</h1>
        </div>
        {admin && tab !== "cashback" ? (
          <button className="btn primary" onClick={() => setEditing(
            tab === "cupons" ? { kind: "cupom", item: {
              type: "valor", active: true, store_share_bp: defaults.store_share_bp ?? 0, usage_limit: defaults.usage_limit ?? null,
              valid_to: couponDefaultValidTo(defaults.valid_days), rules: { per_customer_limit: 1, ...(defaults.min_order_cents ? { min_order_cents: defaults.min_order_cents } : {}) },
            } }
              : tab === "banners" ? { kind: "banner", item: { active: true } }
                : { kind: "campanha", item: { trigger: "carrinho", channel: "push", active: true, schedule: {}, link: { kind: "auto" }, audience: { kind: "todos" } } })}>
            {tab === "cupons" ? "Novo cupom" : tab === "banners" ? "Novo banner" : "Nova campanha"}
          </button>
        ) : null}
      </div>

      <div className="kpis">
        <div className="card kpi"><p>Cupons ativos</p><strong>{activeCoupons}</strong>
          <p>{plural(data.coupons.reduce((a, c) => a + c.uses, 0), "uso", "usos")} · {brl(data.coupons.reduce((a, c) => a + c.discount_cents, 0))} de desconto</p></div>
        <div className="card kpi"><p>Mensagens automáticas</p><strong>{autoOn} {autoOn === 1 ? "ligada" : "ligadas"}</strong>
          <p>{plural(data.campaigns.reduce((a, c) => a + c.sent_30d, 0), "enviada", "enviadas")} em 30 dias</p></div>
        <div className="card kpi"><p>Cashback e bônus dados (30 dias)</p><strong>{brl(data.cashback.given_30d)}</strong>
          <p>{brl(data.cashback.used_30d)} já usado nos pedidos</p></div>
        <div className="card kpi"><p>Indicações (30 dias)</p><strong>{data.referral.signups_30d}</strong>
          <p>{data.referral.converted_30d} já {data.referral.converted_30d === 1 ? "fez" : "fizeram"} o 1º pedido</p></div>
      </div>

      <div className="seg js-start">
        {(["cupons", "banners", "campanhas", "cashback"] as Tab[]).map((t) => (
          <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
            {t === "cupons" ? `Cupons (${data.coupons.length})` : t === "banners" ? `Banners (${data.banners.length})`
              : t === "campanhas" ? `Mensagens (${data.campaigns.length})` : "Cashback e indicação"}
          </button>
        ))}
      </div>
      {!admin ? <p className="muted small-up">Só o franqueado cria e altera. Você pode acompanhar os resultados.</p> : null}

      {tab === "cupons" ? <CouponsTab coupons={data.coupons} admin={admin} onEdit={(c) => setEditing({ kind: "cupom", item: c })} /> : null}
      {tab === "banners" ? <BannersTab banners={data.banners} admin={admin} onEdit={(b) => setEditing({ kind: "banner", item: b })} /> : null}
      {tab === "campanhas" ? <CampaignsTab campaigns={campaigns} extras={extras} audience={data.audience} audienceEmail={data.audience_email} admin={admin} onChange={reload}
        onEdit={(c) => setEditing({ kind: "campanha", item: c })} /> : null}
      {tab === "cashback" ? <CashbackTab data={data} admin={admin} onChange={reload} /> : null}

      {editing ? (
        <div className="drawer-bg" onClick={() => setEditing(null)}>
          <aside className="drawer" onClick={(e) => e.stopPropagation()}>
            {editing.kind === "cupom" ? <CouponForm item={editing.item} stores={data.stores} onDone={() => { setEditing(null); reload(); }} onClose={() => setEditing(null)} /> : null}
            {editing.kind === "banner" ? <BannerForm item={editing.item} stores={data.stores} onDone={() => { setEditing(null); reload(); }} onClose={() => setEditing(null)} /> : null}
            {editing.kind === "campanha" ? <CampaignForm item={editing.item} coupons={data.coupons} stores={data.stores} extras={extras} onDone={() => { setEditing(null); reload(); }} onClose={() => setEditing(null)} /> : null}
          </aside>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Listas
// ---------------------------------------------------------------------------
function CouponsTab({ coupons, admin, onEdit }: { coupons: Coupon[]; admin: boolean; onEdit: (c: Coupon) => void }) {
  return (
    <table className="table">
      <thead><tr><th>Cupom</th><th>Desconto</th><th>Regras</th><th>Validade</th><th>Usos</th><th>Vendeu</th><th /></tr></thead>
      <tbody>
        {coupons.length === 0 ? <tr><td colSpan={7} className="muted td-empty">Nenhum cupom ainda.</td></tr> : null}
        {coupons.map((c) => {
          const expired = c.valid_to && new Date(c.valid_to) < new Date();
          const rules = [
            c.rules.min_order_cents ? `pedido a partir de ${brl(c.rules.min_order_cents)}` : null,
            c.rules.first_order_only ? "só 1º pedido" : null,
            c.store_name ? `só ${c.store_name}` : null,
            c.store_share_bp === 10000 ? "loja paga o desconto" : c.store_share_bp > 0 ? `loja paga ${c.store_share_bp / 100}% do desconto` : "app paga o desconto",
            c.rules.show_in_app ? "aparece no app" : "exclusivo (só quem recebe o código)",
            ...couponExtraRulesText(c.rules),
          ].filter(Boolean).join(" · ");
          return (
            <tr key={c.id} className={!c.active || expired ? "faded" : ""}>
              <td className="nowrap"><strong className="code">{c.code}</strong><div className="muted small-up">{c.title ?? ""}</div></td>
              <td className="nowrap">{couponValue(c)}{c.type === "percentual" && c.rules.max_discount_cents ? <div className="muted small-up">até {brl(c.rules.max_discount_cents)}</div> : null}</td>
              <td className="small-up">{rules || <span className="muted">qualquer pedido</span>}</td>
              <td className="small-up nowrap">{!c.active ? <span className="tag pay-due">Pausado</span> : expired ? <span className="tag pay-due">Vencido</span>
                : c.valid_to ? `até ${shortDate(c.valid_to)}` : "sem prazo"}</td>
              <td>{c.uses}{c.usage_limit ? ` de ${c.usage_limit}` : ""}</td>
              <td className="price">{brl(c.sales_cents)}<div className="muted small-up">{brl(c.discount_cents)} de desconto</div><div className="muted small-up">loja {brl(c.discount_store_cents ?? 0)} · app {brl(c.discount_cents - (c.discount_store_cents ?? 0))}</div></td>
              <td>{admin ? <button className="btn sm" onClick={() => onEdit(c)}>Editar</button> : null}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function BannerPreview({ b }: { b: Partial<Banner> }) {
  return (
    <div className="banner-preview" style={b.image_url ? { backgroundImage: `linear-gradient(90deg, rgba(27,27,31,.78), rgba(27,27,31,.1)), url(${b.image_url})` } : undefined}>
      <span className="banner-kicker">{b.title || "Título do banner"}</span>
      <strong>{b.subtitle || "Uma frase curta sobre a oferta"}</strong>
      {b.cta_label ? <span className="banner-cta">{b.cta_label}</span> : null}
    </div>
  );
}

function BannersTab({ banners, admin, onEdit }: { banners: Banner[]; admin: boolean; onEdit: (b: Banner) => void }) {
  if (!banners.length) return <div className="card"><p className="muted empty-note">Nenhum banner. Eles aparecem no topo da vitrine do app, na ordem que você escolher.</p></div>;
  return (
    <div className="banner-grid">
      {banners.map((b) => {
        const now = new Date();
        const live = b.active && (!b.starts_at || new Date(b.starts_at) <= now) && (!b.ends_at || new Date(b.ends_at) > now);
        return (
          <div key={b.id} className={`card banner-card${live ? "" : " faded"}`}>
            <BannerPreview b={b} />
            <div className="row">
              <div className="small-up">
                <span className={`tag ${live ? "pay-paid" : "pay-due"}`}>{live ? "No ar" : !b.active ? "Pausado" : b.starts_at && new Date(b.starts_at) > now ? `Entra ${shortDate(b.starts_at)}` : "Encerrado"}</span>{" "}
                {b.store_name ? `abre ${b.store_name}` : b.coupon_code ? `cupom ${b.coupon_code}` : "abre a lista de lojas"}
                {b.ends_at ? ` · até ${shortDate(b.ends_at)}` : ""}
              </div>
              {admin ? <button className="btn sm" onClick={() => onEdit(b)}>Editar</button> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CampaignsTab({ campaigns, extras, audience, audienceEmail, admin, onEdit, onChange }: {
  campaigns: Campaign[]; extras: Extras | null; audience: number; audienceEmail: number; admin: boolean; onEdit: (c: Campaign) => void; onChange: () => void;
}) {
  const [confirm, setConfirm] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const send = async (id: string) => {
    const { data, error } = await getSupabase().rpc("city_send_campaign", { campaign: id });
    setConfirm(null);
    setMsg(error ? error.message : `Mensagem na fila para ${data} ${data === 1 ? "pessoa" : "pessoas"}.`);
    onChange();
  };
  return (
    <>
      <div className="tip">
        <strong>As mensagens automáticas saem sozinhas</strong>
        <span>O sistema confere a cada 5 minutos quem se encaixa e manda uma vez só para cada pessoa. Só recebe quem aceitou receber novidades no app (regra da LGPD).
          WhatsApp de marketing precisa de um modelo aprovado pela Meta; enquanto a conta não estiver ligada, os envios aparecem como &quot;simulados&quot;.</span>
      </div>
      {extras ? <SendRules rules={extras.rules} withApp={extras.with_app} admin={admin} onChange={onChange} /> : null}
      {msg ? <p className="ok-text">{msg}</p> : null}
      <table className="table">
        <thead><tr><th>Mensagem</th><th>Quando sai</th><th>Canal</th><th>Enviadas (30 dias)</th><th>Abriram</th><th>Pedidos em até 48 h</th><th /></tr></thead>
        <tbody>
          {campaigns.length === 0 ? <tr><td colSpan={7} className="muted td-empty">Nenhuma mensagem ainda. Comece pelo carrinho abandonado: é a que mais traz pedido.</td></tr> : null}
          {campaigns.map((c) => (
            <tr key={c.id} className={c.active ? "" : "faded"}>
              <td><strong>{c.title ?? TRIGGERS[c.trigger].label}</strong><div className="muted small-up msg-preview">{c.message}</div>
                {c.audience?.kind && c.audience.kind !== "todos" ? <div className="muted small-up">Para: {AUDIENCES[c.audience.kind]}</div> : null}
                {c.message_b && c.stats_a && c.stats_b ? <AbResult a={c.stats_a} b={c.stats_b} /> : null}</td>
              <td className="small-up">{TRIGGERS[c.trigger].label}{!c.active ? <> · <span className="tag pay-due">Pausada</span></> : null}
                {c.trigger === "dia_fraco" ? <div className="muted">{(c.schedule.weekdays ?? [1, 2]).map((d) => WEEKDAYS[d - 1]).join(", ")} às {c.schedule.hour ?? 18}h</div> : null}</td>
              <td>{c.channel === "push" ? "Push" : c.channel === "email" ? "E-mail" : "WhatsApp"}</td>
              <td>{c.sent_30d}{c.pending ? <span className="muted small-up"> · {c.pending} na fila</span> : null}</td>
              <td>{c.channel === "push" && c.stats ? <>{c.stats.opened}<span className="muted small-up"> ({pct(c.stats.opened, c.stats.sent)})</span></> : <span className="muted">—</span>}</td>
              <td>{c.orders_48h}{c.sent_30d ? <span className="muted small-up"> ({Math.round((c.orders_48h / c.sent_30d) * 100)}%)</span> : null}</td>
              <td className="actions">
                {admin && c.trigger === "manual" && c.active ? (
                  confirm === c.id
                    ? <><button className="btn sm primary" onClick={() => send(c.id)}>Confirmar envio para {c.channel === "email" ? audienceEmail : audience}</button><button className="btn sm" onClick={() => setConfirm(null)}>Voltar</button></>
                    : <button className="btn sm primary" onClick={() => setConfirm(c.id)}>Enviar agora</button>
                ) : null}
                {admin ? <button className="btn sm" onClick={() => onEdit(c)}>Editar</button> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** Teste de dois textos: qual vendeu mais. */
function AbResult({ a, b }: { a: Stats; b: Stats }) {
  const ra = a.sent ? a.orders / a.sent : 0;
  const rb = b.sent ? b.orders / b.sent : 0;
  const enough = a.sent >= 20 && b.sent >= 20;
  return (
    <div className="ab small-up">
      <span>Texto A: {a.sent} env. · {pct(a.opened, a.sent)} abriram · {a.orders} pedidos</span>
      <span>Texto B: {b.sent} env. · {pct(b.opened, b.sent)} abriram · {b.orders} pedidos</span>
      <strong>{!enough ? "Ainda poucos envios para saber qual é melhor" : ra === rb ? "Empate até agora" : `O texto ${ra > rb ? "A" : "B"} está vendendo mais`}</strong>
    </div>
  );
}

/** Limite por semana e horário de silêncio da cidade. */
function SendRules({ rules, withApp, admin, onChange }: { rules: Extras["rules"]; withApp: number; admin: boolean; onChange: () => void }) {
  const { city } = useCity();
  const [cap, setCap] = useState(String(rules.week_cap));
  const [qs, setQs] = useState(String(rules.quiet_start));
  const [qe, setQe] = useState(String(rules.quiet_end));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    const { error } = await getSupabase().rpc("city_save_message_rules", { city: city.id, week_cap: Number(cap) || 0, quiet_start: Number(qs) || 0, quiet_end: Number(qe) || 0 });
    setBusy(false);
    setNote(error ? error.message : "Regras salvas.");
    if (!error) onChange();
  };
  return (
    <div className="card send-rules">
      <div>
        <strong>Regras para não cansar o cliente</strong>
        <p className="muted small-up">Excesso de mensagem é o motivo número 1 para a pessoa desligar as notificações. Os avisos do pedido não contam no limite.
          {" "}{withApp} {withApp === 1 ? "cliente tem" : "clientes têm"} o app instalado com avisos ligados.</p>
      </div>
      <div className="fields-3">
        <label className="field">Máximo de propagandas por semana (0 = sem limite)
          <input inputMode="numeric" value={cap} disabled={!admin} onChange={(e) => setCap(e.target.value.replace(/\D/g, "").slice(0, 2))} /></label>
        <label className="field">Silêncio começa às (hora)
          <input inputMode="numeric" value={qs} disabled={!admin} onChange={(e) => setQs(e.target.value.replace(/\D/g, "").slice(0, 2))} /></label>
        <label className="field">e termina às (hora)
          <input inputMode="numeric" value={qe} disabled={!admin} onChange={(e) => setQe(e.target.value.replace(/\D/g, "").slice(0, 2))} /></label>
      </div>
      <p className="muted small-up">No silêncio as automáticas esperam e o envio manual sai quando o silêncio acaba. Quem fez pedido nas últimas 2 horas também não recebe propaganda.</p>
      {admin ? <div className="row" style={{ justifyContent: "flex-start", gap: 12 }}>
        <button className="btn sm primary" disabled={busy} onClick={save}>{busy ? "Salvando…" : "Salvar regras"}</button>
        {note ? <span className="muted small-up">{note}</span> : null}
      </div> : null}
    </div>
  );
}

function CashbackTab({ data, admin, onChange }: { data: Marketing; admin: boolean; onChange: () => void }) {
  const { city } = useCity();
  const [values, setValues] = useState<Record<string, string>>({});
  const [reward, setReward] = useState(fromCents(data.referral.reward_cents));
  const [friend, setFriend] = useState(fromCents(data.referral.friend_cents));
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const saveStore = async (id: string) => {
    const pct = Number((values[id] ?? "").replace(",", "."));
    if (!Number.isFinite(pct)) return;
    const { error: err } = await getSupabase().rpc("city_set_store_cashback", { store: id, bp: Math.round(pct * 100) });
    setError(err?.message ?? null);
    if (!err) { setMsg("Cashback salvo."); setValues((v) => { const n = { ...v }; delete n[id]; return n; }); onChange(); }
  };

  return (
    <div className="dash-grid">
      <section className="card">
        <h2>Cashback por loja</h2>
        <p className="muted small-up">O cliente recebe de volta uma parte do que gastou, para usar no próximo pedido. Sai da sua comissão, nunca da parte da loja.
          Saldo em aberto com os clientes: <strong>{brl(data.cashback.open_balance)}</strong>.</p>
        {msg ? <p className="ok-text">{msg}</p> : null}
        {error ? <p className="error">{error}</p> : null}
        <table className="table">
          <thead><tr><th>Loja</th><th>Cashback</th><th /></tr></thead>
          <tbody>
            {data.stores.map((s) => {
              const v = values[s.id] ?? String(s.cashback_bp / 100).replace(".", ",");
              return (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td>{admin ? (
                    <span className="pct"><input className="input" inputMode="decimal" value={v} aria-label={`Cashback de ${s.name}`}
                      onChange={(e) => setValues({ ...values, [s.id]: e.target.value })} />%</span>
                  ) : `${(s.cashback_bp / 100).toLocaleString("pt-BR")}%`}</td>
                  <td>{admin && values[s.id] !== undefined ? <button className="btn sm primary" onClick={() => saveStore(s.id)}>Salvar</button> : null}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <section className="card">
        <h2>Indique e ganhe</h2>
        <p className="muted small-up">Cada cliente tem um código no app. O amigo que usa o código ganha um valor de boas-vindas na hora.
          Quem indicou ganha quando o amigo recebe o primeiro pedido.</p>
        <div className="fields-2 mt-12">
          <label className="field">Quem indica ganha (R$)<input value={reward} disabled={!admin} inputMode="decimal" onChange={(e) => setReward(e.target.value)} /></label>
          <label className="field">O amigo ganha (R$)<input value={friend} disabled={!admin} inputMode="decimal" onChange={(e) => setFriend(e.target.value)} /></label>
        </div>
        {admin ? (
          <button className="btn primary mt-12" onClick={async () => {
            const { error: err } = await getSupabase().rpc("city_set_referral", { city: city.id, reward_cents: toCents(reward), friend_cents: toCents(friend) });
            setError(err?.message ?? null);
            if (!err) { setMsg("Valores da indicação salvos."); onChange(); }
          }}>Salvar valores</button>
        ) : null}
        <p className="muted small-up mt-12">Últimos 30 dias: {data.referral.signups_30d} amigos entraram com código, {data.referral.converted_30d} já pediram.</p>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Formulários (na gaveta lateral)
// ---------------------------------------------------------------------------
function useSave(rpc: string, onDone: () => void) {
  const { city } = useCity();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (payload: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const { error: err } = await getSupabase().rpc(rpc as "city_save_coupon", { city: city.id, data: payload as never });
    setBusy(false);
    if (err) setError(err.message);
    else onDone();
  };
  return { save, busy, error };
}

function FormHead({ title, onClose }: { title: string; onClose: () => void }) {
  return <div className="row"><h2 className="h1">{title}</h2><button className="btn sm" onClick={onClose}>Fechar</button></div>;
}

function CouponForm({ item, stores, onDone, onClose }: {
  item: Partial<Coupon>; stores: Marketing["stores"]; onDone: () => void; onClose: () => void;
}) {
  const { save, busy, error } = useSave("city_save_coupon", onDone);
  const [code, setCode] = useState(item.code ?? "");
  const [title, setTitle] = useState(item.title ?? "");
  const [type, setType] = useState<Coupon["type"]>(item.type ?? "valor");
  const [value, setValue] = useState(item.type === "percentual" ? String((item.value ?? 0) / 100).replace(".", ",") : fromCents(item.value));
  const [minOrder, setMinOrder] = useState(fromCents(item.rules?.min_order_cents));
  const [maxDiscount, setMaxDiscount] = useState(fromCents(item.rules?.max_discount_cents));
  const [firstOnly, setFirstOnly] = useState(!!item.rules?.first_order_only);
  const [perCustomer, setPerCustomer] = useState(String(item.rules?.per_customer_limit ?? 1));
  const [limit, setLimit] = useState(item.usage_limit ? String(item.usage_limit) : "");
  const [from, setFrom] = useState(toLocalInput(item.valid_from ?? null));
  const [to, setTo] = useState(toLocalInput(item.valid_to ?? null));
  const [store, setStore] = useState(item.store_id ?? "");
  const [show, setShow] = useState(item.rules?.show_in_app ?? true);
  const [active, setActive] = useState(item.active ?? true);
  const [storeShare, setStoreShare] = useState(String((item.store_share_bp ?? 0) / 100).replace(".", ","));
  const [example, setExample] = useState("50,00");
  const [extra, setExtra] = useState<CouponExtraRules>({
    payment_methods: item.rules?.payment_methods ?? [], order_types: item.rules?.order_types ?? [], segment_ids: item.rules?.segment_ids ?? [],
    weekdays: item.rules?.weekdays ?? [], from_time: item.rules?.from_time ?? null, to_time: item.rules?.to_time ?? null,
  });
  const { city } = useCity();
  const [segments, setSegments] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    let alive = true;
    getSupabase().from("segments").select("id, name").eq("city_id", city.id).order("position").order("name")
      .then(({ data }) => { if (alive) setSegments(data ?? []); });
    return () => { alive = false; };
  }, [city.id]);

  const valueNow = type === "percentual" ? Math.round(Number(value.replace(",", ".")) * 100) || 0 : type === "valor" ? toCents(value) ?? 0 : 0;
  const shareBp = Math.min(10000, Math.max(0, Math.round(Number(storeShare.replace(",", ".")) * 100) || 0));
  const EXAMPLE_FEE = 600;
  const preview = couponCostPreview(
    { type, value: valueNow, maxDiscountCents: type === "percentual" && maxDiscount ? toCents(maxDiscount) : null, storeShareBp: shareBp },
    toCents(example) ?? 0, EXAMPLE_FEE, limit ? Number(limit) : null);

  const submit = () => save({
    id: item.id ?? null, code, title, type, store_id: store || null, active, store_share_bp: shareBp,
    value: type === "percentual" ? Math.round(Number(value.replace(",", ".")) * 100) : type === "valor" ? toCents(value) : 0,
    usage_limit: limit ? Number(limit) : null, valid_from: fromLocalInput(from), valid_to: fromLocalInput(to),
    rules: {
      ...(minOrder ? { min_order_cents: toCents(minOrder) } : {}),
      ...(type === "percentual" && maxDiscount ? { max_discount_cents: toCents(maxDiscount) } : {}),
      ...(firstOnly ? { first_order_only: true } : {}),
      per_customer_limit: Math.max(1, Number(perCustomer) || 1),
      show_in_app: show,
      // cupom de uma loja só não usa segmento
      ...cleanCouponExtraRules(store ? { ...extra, segment_ids: [] } : extra),
    },
  });

  return (
    <div className="card form-card">
      <FormHead title={item.id ? `Cupom ${item.code}` : "Novo cupom"} onClose={onClose} />
      <div className="fields-2">
        <label className="field">Código que o cliente digita<input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s/g, ""))} placeholder="SEXTA10" /></label>
        <label className="field">Nome no app<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="10% na sexta" /></label>
      </div>
      <div className="fields-2">
        <label className="field">Tipo
          <select value={type} onChange={(e) => setType(e.target.value as Coupon["type"])}>
            {Object.entries(COUPON_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        {type === "valor" ? <label className="field">Desconto (R$)<input value={value} inputMode="decimal" onChange={(e) => setValue(e.target.value)} placeholder="5,00" /></label> : null}
        {type === "percentual" ? <label className="field">Desconto (%)<input value={value} inputMode="decimal" onChange={(e) => setValue(e.target.value)} placeholder="10" /></label> : null}
        {type === "frete_gratis" ? <p className="muted small-up" style={{ alignSelf: "end" }}>O cliente não paga a entrega. A taxa é dividida como definido abaixo.</p> : null}
      </div>
      <div className="fields-2">
        <label className="field">Pedido mínimo (R$)<input value={minOrder} inputMode="decimal" onChange={(e) => setMinOrder(e.target.value)} placeholder="sem mínimo" /></label>
        {type === "percentual"
          ? <label className="field">Desconto máximo (R$)<input value={maxDiscount} inputMode="decimal" onChange={(e) => setMaxDiscount(e.target.value)} placeholder="sem teto" /></label>
          : <span />}
      </div>
      <div className="fields-2">
        <label className="field">Vale a partir de<input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field">Vale até<input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <div className="fields-2">
        <label className="field">Usos por cliente<input value={perCustomer} inputMode="numeric" onChange={(e) => setPerCustomer(e.target.value.replace(/\D/g, ""))} /></label>
        <label className="field">Limite total de usos<input value={limit} inputMode="numeric" onChange={(e) => setLimit(e.target.value.replace(/\D/g, ""))} placeholder="sem limite" /></label>
      </div>
      <label className="field">Vale em
        <select value={store} onChange={(e) => setStore(e.target.value)}>
          <option value="">Todas as lojas da cidade</option>
          {stores.map((s) => <option key={s.id} value={s.id}>Só em {s.name}</option>)}
        </select>
      </label>
      <div className="fields-2">
        <label className="field">Parte da loja no desconto (%)<input value={storeShare} inputMode="decimal" onChange={(e) => setStoreShare(e.target.value)} placeholder="0" aria-label="Parte da loja no desconto" /></label>
        <label className="field">Pedido de exemplo (R$)<input value={example} inputMode="decimal" onChange={(e) => setExample(e.target.value)} aria-label="Pedido de exemplo" /></label>
      </div>
      <div className="tip" data-testid="coupon-preview">
        <strong>Prévia do custo</strong>
        <span>
          Em um pedido de {brl(toCents(example) ?? 0)}{type === "frete_gratis" ? ` com entrega de ${brl(EXAMPLE_FEE)}` : ""}, o cliente ganha {brl(preview.discountCents)} de desconto:
          a loja paga {brl(preview.storeCents)} e o app paga {brl(preview.appCents)}.
          {preview.maxStoreCents != null && preview.maxAppCents != null
            ? ` Se os ${limit} usos forem feitos com esse valor, custa até ${brl(preview.maxStoreCents)} para ${store ? "a loja" : "as lojas"} e ${brl(preview.maxAppCents)} para o app.`
            : " Sem limite total de usos, o custo não tem teto."}
        </span>
      </div>
      <CouponExtraFields value={extra} onChange={setExtra} segments={store ? undefined : segments} />
      <label className="check"><input type="checkbox" checked={firstOnly} onChange={(e) => setFirstOnly(e.target.checked)} /> Só no primeiro pedido do cliente</label>
      <label className="check"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Mostrar em &quot;Meus cupons&quot; no app</label>
      <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Cupom ativo</label>
      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" disabled={busy} onClick={submit}>{busy ? "Salvando…" : "Salvar cupom"}</button>
    </div>
  );
}

function BannerForm({ item, stores, onDone, onClose }: {
  item: Partial<Banner>; stores: Marketing["stores"]; onDone: () => void; onClose: () => void;
}) {
  const { city } = useCity();
  const { save, busy, error } = useSave("city_save_banner", onDone);
  const [b, setB] = useState<Partial<Banner>>(item);
  const [upErr, setUpErr] = useState<string | null>(null);
  const set = (k: keyof Banner, v: unknown) => setB((cur) => ({ ...cur, [k]: v }));

  const upload = async (file: File) => {
    setUpErr(null);
    if (file.size > 2 * 1024 * 1024) { setUpErr("A imagem pode ter até 2 MB"); return; }
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${city.id}/${crypto.randomUUID()}.${ext}`;
    const sb = getSupabase();
    const { error: err } = await sb.storage.from("banners").upload(path, file, { contentType: file.type });
    if (err) { setUpErr("Não deu para enviar a imagem. Use JPG, PNG ou WEBP."); return; }
    set("image_url", sb.storage.from("banners").getPublicUrl(path).data.publicUrl);
  };

  return (
    <div className="card form-card">
      <FormHead title={item.id ? "Editar banner" : "Novo banner"} onClose={onClose} />
      <BannerPreview b={b} />
      <label className="field">Chamada pequena<input value={b.title ?? ""} onChange={(e) => set("title", e.target.value)} placeholder="Só nesta sexta" /></label>
      <label className="field">Frase principal<input value={b.subtitle ?? ""} onChange={(e) => set("subtitle", e.target.value)} placeholder="Frete grátis em pedidos acima de R$ 40" /></label>
      <div className="fields-2">
        <label className="field">Texto do botão<input value={b.cta_label ?? ""} onChange={(e) => set("cta_label", e.target.value)} placeholder="Ver lojas" /></label>
        <label className="field">Cupom (opcional)<input value={b.coupon_code ?? ""} onChange={(e) => set("coupon_code", e.target.value.toUpperCase())} placeholder="SEXTA10" /></label>
      </div>
      <label className="field">Ao tocar, abre
        <select value={b.store_id ?? ""} onChange={(e) => set("store_id", e.target.value || null)}>
          <option value="">A lista de lojas</option>
          {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label className="field">Foto de fundo (opcional, até 2 MB)
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
      </label>
      {b.image_url ? <button className="linkbtn" onClick={() => set("image_url", null)}>Tirar a foto</button> : null}
      {upErr ? <p className="error">{upErr}</p> : null}
      <div className="fields-2">
        <label className="field">Entra no ar<input type="datetime-local" value={toLocalInput(b.starts_at ?? null)} onChange={(e) => set("starts_at", fromLocalInput(e.target.value))} /></label>
        <label className="field">Sai do ar<input type="datetime-local" value={toLocalInput(b.ends_at ?? null)} onChange={(e) => set("ends_at", fromLocalInput(e.target.value))} /></label>
      </div>
      <label className="check"><input type="checkbox" checked={b.active ?? true} onChange={(e) => set("active", e.target.checked)} /> Banner ativo</label>
      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" disabled={busy} onClick={() => save({ ...b })}>{busy ? "Salvando…" : "Salvar banner"}</button>
    </div>
  );
}

function CampaignForm({ item, coupons, stores, extras, onDone, onClose }: {
  item: Partial<Campaign>; coupons: Coupon[]; stores: Marketing["stores"]; extras: Extras | null; onDone: () => void; onClose: () => void;
}) {
  const { city } = useCity();
  const [upErr, setUpErr] = useState<string | null>(null);
  const { save, busy, error } = useSave("city_save_campaign", onDone);
  const [c, setC] = useState<Partial<Campaign>>(item);
  const set = (k: keyof Campaign, v: unknown) => setC((cur) => ({ ...cur, [k]: v }));
  const sch = c.schedule ?? {};
  const setSch = (k: string, v: unknown) => set("schedule", { ...sch, [k]: v });
  const trigger = (c.trigger ?? "carrinho") as Trigger;
  const coupon = coupons.find((x) => x.id === c.coupon_id);
  const fill = (t: string) => t.replace(/\{nome\}/g, "Karoline").replace(/\{loja\}/g, "Burger da Praça").replace(/\{cupom\}/g, coupon?.code ?? "");
  const preview = fill(c.message ?? "");
  const link = c.link ?? { kind: "auto" as LinkKind };
  const aud = c.audience ?? { kind: "todos" as AudienceKind };
  const upload = async (file: File) => {
    setUpErr(null);
    if (file.size > 1024 * 1024) { setUpErr("A foto da notificação pode ter até 1 MB (foto leve abre mais rápido no 4G)"); return; }
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${city.id}/aviso-${crypto.randomUUID()}.${ext}`;
    const sb = getSupabase();
    const { error: err } = await sb.storage.from("banners").upload(path, file, { contentType: file.type });
    if (err) { setUpErr("Não deu para enviar a foto. Use JPG, PNG ou WEBP."); return; }
    set("image_url", sb.storage.from("banners").getPublicUrl(path).data.publicUrl);
  };
  const weekdays = sch.weekdays ?? [1, 2];

  return (
    <div className="card form-card">
      <FormHead title={item.id ? "Editar mensagem" : "Nova mensagem"} onClose={onClose} />
      <label className="field">{c.channel === "email" ? "Assunto do e-mail" : "Nome (só para você)"}<input value={c.title ?? ""} onChange={(e) => set("title", e.target.value)} placeholder={TRIGGERS[trigger].label} /></label>
      <div className="fields-2">
        <label className="field">Quando sai
          <select value={trigger} onChange={(e) => set("trigger", e.target.value)}>
            {Object.entries(TRIGGERS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
        <label className="field">Por onde
          <select value={c.channel ?? "push"} onChange={(e) => set("channel", e.target.value)}>
            <option value="push">Notificação no celular (push)</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="email">E-mail</option>
          </select>
        </label>
      </div>
      {c.channel === "email" ? <p className="muted small-up">O e-mail só vai para quem marcou que aceita promoções por e-mail. O nome da campanha vira o assunto, e todo e-mail leva o link para sair da lista.</p> : null}
      <p className="muted small-up">{TRIGGERS[trigger].hint}</p>
      {trigger === "carrinho" ? <label className="field">Depois de quantos minutos parado<input inputMode="numeric" value={String(sch.minutes ?? 20)} onChange={(e) => setSch("minutes", Number(e.target.value.replace(/\D/g, "")) || 20)} /></label> : null}
      {trigger === "boas_vindas" ? <label className="field">Quantos dias depois de criar a conta<input inputMode="numeric" value={String(sch.days ?? 1)} onChange={(e) => setSch("days", Number(e.target.value.replace(/\D/g, "")) || 1)} /></label> : null}
      {trigger === "repor" ? (
        <div className="fields-2">
          <label className="field">Ramo da loja
            <select value={sch.segment_id ?? ""} onChange={(e) => setSch("segment_id", e.target.value || undefined)}>
              <option value="">Gás e água</option>
              {(extras?.segments ?? []).filter((g) => g.icon !== "flame").map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </label>
          <label className="field">Dias depois do último pedido<input inputMode="numeric" value={String(sch.days ?? 25)} onChange={(e) => setSch("days", Number(e.target.value.replace(/\D/g, "")) || 25)} /></label>
        </div>
      ) : null}
      {trigger === "sumido" ? <label className="field">Sem pedir há quantos dias<input inputMode="numeric" value={String(sch.days ?? 15)} onChange={(e) => setSch("days", Number(e.target.value.replace(/\D/g, "")) || 15)} /></label> : null}
      {trigger === "dia_fraco" ? (
        <div className="fields-2">
          <div className="field">Dias
            <div className="row" style={{ justifyContent: "flex-start", gap: 6, flexWrap: "wrap" }}>
              {WEEKDAYS.map((d, i) => (
                <button key={d} type="button" className={`chip${weekdays.includes(i + 1) ? " on" : ""}`}
                  onClick={() => setSch("weekdays", weekdays.includes(i + 1) ? weekdays.filter((x) => x !== i + 1) : [...weekdays, i + 1].sort())}>{d}</button>
              ))}
            </div>
          </div>
          <label className="field">A partir de que hora<input inputMode="numeric" value={String(sch.hour ?? 18)} onChange={(e) => setSch("hour", Math.min(23, Number(e.target.value.replace(/\D/g, "")) || 0))} /></label>
        </div>
      ) : null}
      <label className="field">Textos prontos
        <select value="" onChange={(e) => { if (e.target.value) set("message", e.target.value); }} aria-label="Textos prontos">
          <option value="">Escolha um texto pronto para começar ({MESSAGE_TEMPLATES[trigger].length} para {TRIGGERS[trigger].label.toLowerCase()})</option>
          {MESSAGE_TEMPLATES[trigger].map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      <label className="field">Mensagem
        <textarea rows={4} maxLength={500} value={c.message ?? ""} onChange={(e) => set("message", e.target.value)}
          placeholder="{nome}, sua sacola da {loja} está te esperando! Use o cupom {cupom} e ganhe desconto." />
      </label>
      <p className="muted small-up">Use {"{nome}"} para o primeiro nome{TRIGGERS_WITH_STORE.includes(trigger) ? <>, {"{loja}"} para a loja</> : null} e {"{cupom}"} para o cupom{trigger === "cupom_vencendo" ? " (aqui é o cupom da própria pessoa)" : ""}. {(c.message ?? "").length}/500</p>
      {c.channel === "push" ? (
        <>
          <label className="field">Segundo texto para testar (opcional)
            <textarea rows={3} maxLength={500} value={c.message_b ?? ""} onChange={(e) => set("message_b", e.target.value)}
              placeholder="Metade dos clientes recebe este texto. O painel mostra qual vendeu mais." />
          </label>
          <label className="field">Título da notificação (até 40 letras chamam mais atenção)
            <input maxLength={60} value={c.push_title ?? ""} onChange={(e) => set("push_title", e.target.value)} placeholder="[MARCA]" />
          </label>
          <label className="field">Foto (opcional, até 1 MB): aparece grande na notificação e na central de avisos
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
          </label>
          {c.image_url ? <button className="linkbtn" onClick={() => set("image_url", null)}>Tirar a foto</button> : null}
          {upErr ? <p className="error">{upErr}</p> : null}
        </>
      ) : null}
      <div className="fields-2">
        <label className="field">Ao tocar, abre
          <select value={link.kind ?? "auto"} onChange={(e) => set("link", { kind: e.target.value as LinkKind, store_id: link.store_id })}>
            {Object.entries(LINKS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        {link.kind === "loja" ? (
          <label className="field">Qual loja
            <select value={link.store_id ?? ""} onChange={(e) => set("link", { kind: "loja", store_id: e.target.value || undefined })}>
              <option value="">Escolha</option>
              {stores.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
            </select>
          </label>
        ) : <div />}
      </div>
      <div className="fields-2">
        <label className="field">Para quem vai
          <select value={aud.kind ?? "todos"} onChange={(e) => set("audience", { kind: e.target.value as AudienceKind })}>
            {Object.entries(AUDIENCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        {aud.kind === "pediu_loja" ? (
          <label className="field">Qual loja
            <select value={aud.store_id ?? ""} onChange={(e) => set("audience", { kind: "pediu_loja", store_id: e.target.value || undefined })}>
              <option value="">Escolha</option>
              {stores.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
            </select>
          </label>
        ) : aud.kind === "bairro" ? (
          <label className="field">Qual bairro
            <select value={aud.neighborhood_id ?? ""} onChange={(e) => set("audience", { kind: "bairro", neighborhood_id: e.target.value || undefined })}>
              <option value="">Escolha</option>
              {(extras?.neighborhoods ?? []).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
            </select>
          </label>
        ) : <div />}
      </div>
      <label className="field">Cupom junto (opcional)
        <select value={c.coupon_id ?? ""} onChange={(e) => set("coupon_id", e.target.value || null)}>
          <option value="">Sem cupom</option>
          {coupons.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.code} · {couponValue(x)}</option>)}
        </select>
      </label>
      {unknownVariables(c.message ?? "").length ? <p className="error">Estas palavras entre chaves não são trocadas no envio: {unknownVariables(c.message ?? "").join(", ")}</p> : null}
      {needsCoupon(c.message ?? "") && !c.coupon_id ? <p className="warn-text small-up">O texto fala de {"{cupom}"}: escolha o cupom acima, senão a palavra sai vazia.</p> : null}
      {preview.trim() && c.channel === "push" ? (
        <div className="push-preview" aria-label="Como chega no celular">
          <span className="muted small-up">Como chega no celular:</span>
          <div className="push-card">
            <div className="push-head"><span className="push-app">[MARCA]</span><span className="muted">agora</span></div>
            <strong>{fill(c.push_title ?? "") || "[MARCA]"}</strong>
            <span>{preview}</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {c.image_url ? <img src={c.image_url} alt="" /> : null}
            <span className="push-btn">Pedir agora</span>
          </div>
        </div>
      ) : preview.trim() ? <div className="msg-bubble"><span className="muted small-up">Como chega:</span>{preview}</div> : null}
      <label className="check"><input type="checkbox" checked={c.active ?? true} onChange={(e) => set("active", e.target.checked)} /> Ligada</label>
      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" disabled={busy} onClick={() => save({ ...c, trigger, schedule: sch })}>{busy ? "Salvando…" : "Salvar mensagem"}</button>
    </div>
  );
}
