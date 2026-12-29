"use client";

// Ficha da cidade no painel da rede: situação e trava, passos para abrir, dados e contrato, meta,
// o que o franqueado pode fazer sozinho, royalties de cada mês e histórico de mudanças.
import { Loading } from "@/components/ui";
import { bpToInput, checklistProgress, formatBRL, goalPace, parseBRL, parsePercentBp } from "@app/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { Ico } from "@/components/viz";
import { askConfirm, notify } from "@/lib/ask";

type Controls = {
  can_add_stores: boolean; max_stores: number | null; can_coupons: boolean; coupon_max_bp: number | null;
  can_campaigns: boolean; can_banners: boolean; can_team: boolean; commission_min_bp: number | null; commission_max_bp: number | null;
  block_mode: "limitar" | "avisar"; grace_days: number; blocked_at: string | null; blocked_reason: "royalties" | "manual" | null;
  blocked_note: string | null; hold_until: string | null; population: number | null; contract_start: string | null; contract_end: string | null;
  goal_month_cents: number | null; notes: string | null; updated_at: string; open_min_stores: number; open_min_partners: number; support_fee_cents: number;
};
type Charge = { id: string; month: string; sold_cents: number; royalty_bp: number; royalty_cents: number; support_cents: number; amount_cents: number; due_date: string; status: "aberta" | "paga" | "perdoada"; overdue: boolean; paid_at: string | null; note: string | null };
type History = { at: string; who: string; table: string; action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null };
type Profile = {
  id: string; name: string; state: string; status: string; created_at: string; royalty_bp: number; royalty_due_day: number;
  controls: Controls; sold_month_cents: number; first_order_at: string | null;
  checklist: { key: string; label: string; done: boolean; detail?: string }[];
  team: { name: string | null; role: string; phone: string | null }[];
  royalties: Charge[]; history: History[];
};

const dayBr = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");
const monthBr = (ym: string) => ym.split("-").reverse().join("/");
const pctText = (bp: number) => `${bpToInput(bp)}%`;
const moneyInput = (c: number | null) => (c == null ? "" : formatBRL(c).replace(/^R\$\s*/, ""));
const STATUS: Record<Charge["status"], { label: string; tone: "ok" | "warn" | "bad" | "off" }> = {
  aberta: { label: "Em aberto", tone: "warn" }, paga: { label: "Paga", tone: "ok" }, perdoada: { label: "Perdoada", tone: "off" },
};
const FIELD_LABEL: Record<string, string> = {
  can_add_stores: "cadastrar loja", max_stores: "máximo de lojas", can_coupons: "cupons", coupon_max_bp: "teto do cupom", can_campaigns: "campanhas",
  can_banners: "banners", can_team: "equipe", commission_min_bp: "comissão mínima", commission_max_bp: "comissão máxima", block_mode: "trava por royalties",
  grace_days: "dias de tolerância", support_fee_cents: "mensalidade de suporte", open_min_stores: "mínimo de lojas para abrir", open_min_partners: "mínimo de entregadores para abrir", blocked_at: "trava", population: "população", contract_start: "início do contrato", contract_end: "fim do contrato",
  goal_month_cents: "meta do mês", notes: "observações", name: "nome", state: "estado", status: "situação", rules: "regras",
};

const RULE_LABEL: Record<string, string> = {
  royalty_bp: "percentual dos royalties", royalty_due_day: "dia dos royalties", payment_gateway: "forma de receber (Asaas ou Mercado Pago)", auto_dispatch: "despacho automático",
};

/** O que mudou numa linha do histórico, em palavras. */
function changeText(h: History): string {
  if (h.table === "city_royalties") {
    const a = h.after ?? {};
    const m = String(a.month ?? "").slice(0, 7);
    if (h.action === "insert") return `Cobrança de royalties de ${monthBr(m)} gerada: ${formatBRL(Number(a.amount_cents ?? 0))}`;
    return `Royalties de ${monthBr(m)}: ${STATUS[(a.status as Charge["status"]) ?? "aberta"]?.label.toLowerCase() ?? a.status}`;
  }
  if (h.action === "insert") return "Cidade cadastrada";
  if (JSON.stringify(h.before?.rules) !== JSON.stringify(h.after?.rules)) {
    const a = (h.before?.rules ?? {}) as Record<string, unknown>, b = (h.after?.rules ?? {}) as Record<string, unknown>;
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
    const known = keys.map((k) => RULE_LABEL[k]).filter(Boolean);
    const others = keys.length - known.length;
    return `Mudou em Taxas e regras: ${[...known, ...(others ? [`${others} ${known.length ? (others === 1 ? "outra regra" : "outras regras") : others === 1 ? "regra" : "regras"}`] : [])].join(", ")}`;
  }
  const changed = Object.keys(h.after ?? {}).filter((k) => !["updated_at", "updated_by", "blocked_by", "blocked_note", "blocked_reason", "hold_until"].includes(k)
    && JSON.stringify(h.before?.[k]) !== JSON.stringify(h.after?.[k]));
  if (changed.includes("blocked_at")) return h.after?.blocked_at ? `Gestão travada${h.after?.blocked_reason === "royalties" ? " por royalties vencidos" : `: ${h.after?.blocked_note ?? ""}`}` : "Gestão liberada";
  return changed.length ? `Mudou ${changed.map((k) => FIELD_LABEL[k] ?? k).join(", ")}` : "Atualização";
}

type Form = {
  name: string; state: string; population: string; contract_start: string; contract_end: string; goal: string; notes: string;
  can_add_stores: boolean; max_stores: string; can_coupons: boolean; coupon_max: string; can_campaigns: boolean; can_banners: boolean; can_team: boolean;
  commission_min: string; commission_max: string; block_mode: "limitar" | "avisar"; grace_days: string; min_stores: string; min_partners: string; support: string;
};
const toForm = (p: Profile): Form => {
  const k = p.controls;
  return {
    name: p.name, state: p.state, population: k.population?.toString() ?? "", contract_start: k.contract_start ?? "", contract_end: k.contract_end ?? "",
    goal: moneyInput(k.goal_month_cents), notes: k.notes ?? "", can_add_stores: k.can_add_stores, max_stores: k.max_stores?.toString() ?? "",
    can_coupons: k.can_coupons, coupon_max: k.coupon_max_bp == null ? "" : bpToInput(k.coupon_max_bp), can_campaigns: k.can_campaigns,
    can_banners: k.can_banners, can_team: k.can_team, commission_min: k.commission_min_bp == null ? "" : bpToInput(k.commission_min_bp),
    commission_max: k.commission_max_bp == null ? "" : bpToInput(k.commission_max_bp), block_mode: k.block_mode, grace_days: String(k.grace_days),
    min_stores: String(k.open_min_stores), min_partners: String(k.open_min_partners), support: moneyInput(k.support_fee_cents),
  };
};

export function CityProfile({ cityId, onClose, onChanged }: { cityId: string; onClose: () => void; onChanged: () => void }) {
  const [p, setP] = useState<Profile | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // A ficha é comprida: o aviso aparece embaixo da tela, à vista de qualquer botão
  const setMsg = (m: { ok: boolean; text: string }) => notify(m.text, { error: !m.ok });
  const [busy, setBusy] = useState(false);
  const [blockNote, setBlockNote] = useState("");
  const [askBlock, setAskBlock] = useState(false);
  const [forgive, setForgive] = useState<{ id: string; note: string } | null>(null);
  const db = getSupabase();

  const load = useCallback((fill: boolean) => {
    db.rpc("network_city_profile", { city: cityId }).then(({ data, error }) => {
      if (error) return setFailed(error.message);
      const prof = data as unknown as Profile;
      setP(prof);
      if (fill) setForm(toForm(prof));
    });
  }, [db, cityId]);
  useEffect(() => { load(true); }, [load]);

  const done = (text: string, ok = true, fill = false) => { setMsg({ ok, text }); setBusy(false); if (ok) { load(fill); onChanged(); } };

  // Fechar (botão, Esc ou clique fora) não joga fora o que foi digitado sem perguntar
  const dirty = Boolean(p && form && JSON.stringify(form) !== JSON.stringify(toForm(p)));
  const close = async () => {
    if (dirty && !(await askConfirm("O que você mudou na ficha ainda não foi salvo.", { title: "Fechar sem salvar?", ok: "Fechar sem salvar", danger: true }))) return;
    onClose();
  };
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; });
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".ask-box")) void closeRef.current(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  const save = async () => {
    if (!form) return;
    const percent = (v: string) => parsePercentBp(v);
    const cmin = percent(form.commission_min), cmax = percent(form.commission_max), cupom = percent(form.coupon_max);
    if (cmin === undefined || cmax === undefined || cupom === undefined) return setMsg({ ok: false, text: "Percentual inválido: use números como 8 ou 12,5." });
    if (cmin != null && cmax != null && cmin > cmax) return setMsg({ ok: false, text: "A comissão mínima está maior que a máxima." });
    let goal: number | null = null;
    if (form.goal.trim()) { try { goal = parseBRL(form.goal); } catch { return setMsg({ ok: false, text: "Meta do mês em reais, por exemplo 50.000,00." }); } }
    const int = (v: string) => (v.trim() === "" ? null : Number(v.replace(/\D/g, "")));
    const grace = Number(form.grace_days);
    if (!Number.isInteger(grace) || grace < 0 || grace > 30) return setMsg({ ok: false, text: "Tolerância de 0 a 30 dias." });
    let support: number;
    try { support = form.support.trim() ? parseBRL(form.support) : 0; } catch { return setMsg({ ok: false, text: "Mensalidade de suporte em reais, por exemplo 200,00." }); }
    if (support < 0) return setMsg({ ok: false, text: "A mensalidade não pode ser negativa." });
    const minStores = Number(form.min_stores), minPartners = Number(form.min_partners);
    if (![minStores, minPartners].every((n) => Number.isInteger(n) && n >= 0 && n <= 500)) return setMsg({ ok: false, text: "Mínimo para abrir: número inteiro de 0 a 500." });
    setBusy(true);
    const { error } = await db.rpc("network_save_city", {
      city: cityId, data: {
        name: form.name, state: form.state, population: int(form.population), contract_start: form.contract_start || null, contract_end: form.contract_end || null,
        goal_month_cents: goal, notes: form.notes, can_add_stores: form.can_add_stores, max_stores: int(form.max_stores), can_coupons: form.can_coupons,
        coupon_max_bp: cupom, can_campaigns: form.can_campaigns, can_banners: form.can_banners, can_team: form.can_team,
        commission_min_bp: cmin, commission_max_bp: cmax, block_mode: form.block_mode, grace_days: grace,
        open_min_stores: minStores, open_min_partners: minPartners, support_fee_cents: support,
      },
    });
    done(error ? error.message : "Ficha e limites salvos. Valem na hora para o franqueado.", !error, true);
  };

  const block = async (on: boolean) => {
    setBusy(true);
    const { error } = await db.rpc("network_block_city", { city: cityId, block: on, note: on ? blockNote : undefined, hold_days: 7 });
    if (!error) { setAskBlock(false); setBlockNote(""); }
    done(error ? error.message : on ? "Gestão da cidade travada. O franqueado vê o aviso no painel." : "Gestão liberada. Se ainda houver royalties vencidos, a trava automática espera 7 dias.", !error);
  };
  const mark = async (id: string, status: Charge["status"], note?: string) => {
    setBusy(true);
    const { error } = await db.rpc("network_mark_royalty", { charge: id, status, note });
    if (!error) setForgive(null);
    done(error ? error.message : status === "paga" ? "Royalties marcados como pagos." : status === "perdoada" ? "Cobrança perdoada." : "Cobrança voltou para em aberto.", !error);
  };
  const closeLastMonth = async () => {
    const now = new Date();
    const m = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    setBusy(true);
    const { data, error } = await db.rpc("network_close_royalties", { month: `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}-01` });
    done(error ? error.message : data ? `Cobrança do mês passado gerada para ${data} ${data === 1 ? "cidade" : "cidades"}.` : "O mês passado já estava fechado (ou ninguém vendeu).", !error);
  };

  // Ao cadastrar, o banco cria a cidade e os limites juntos: no histórico é um acontecimento só
  const history = (p?.history ?? []).filter((h) => !(h.table === "city_controls" && h.action === "insert") && changeText(h) !== "Atualização");
  const k = p?.controls;
  const goal = p && k ? goalPace(p.sold_month_cents, k.goal_month_cents, new Date()) : null;
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const check = (key: keyof Form, label: string, hint: string) => form ? (
    <label className="check" style={{ alignItems: "flex-start" }}>
      <input type="checkbox" checked={Boolean(form[key])} onChange={(e) => set({ [key]: e.target.checked } as Partial<Form>)} />
      <span>{label}<br /><span className="muted small-up" style={{ fontWeight: 400 }}>{hint}</span></span>
    </label>
  ) : null;

  return (
    <div className="drawer-bg" onClick={() => void close()}>
      <aside className="drawer city-file" role="dialog" onClick={(e) => e.stopPropagation()} aria-label={p ? `Ficha de ${p.name}` : "Ficha da cidade"}>
        <div className="row"><h2>{p ? `${p.name} · ${p.state}` : "Ficha da cidade"}</h2><button className="btn sm" onClick={() => void close()}>Fechar</button></div>
        {failed ? <p className="error">{failed}</p> : null}
        {failed ? null : !p || !k || !form ? <Loading /> : (
          <>
            <section className="card" style={{ borderLeft: `6px solid ${k.blocked_at ? "var(--bad)" : "var(--ok)"}` }}>
              <div className="row">
                <strong>{k.blocked_at ? "Gestão travada" : "Gestão liberada"}</strong>
                {k.blocked_at ? <span className="tag" data-tone="bad">desde {dayBr(k.blocked_at)}</span> : null}
              </div>
              <p className="muted small-up">
                {k.blocked_at
                  ? `${k.blocked_reason === "royalties" ? "Royalties vencidos." : `Motivo: ${(k.blocked_note ?? "não informado").replace(/[.\s]+$/, "")}.`} O franqueado não cadastra loja, cupom, campanha, banner nem equipe, e não muda comissão. Pedidos, lojas e entregadores seguem normais.`
                  : k.hold_until ? `Liberada na mão: a trava automática espera até ${dayBr(k.hold_until)}.` : "O franqueado usa o painel normalmente, dentro dos limites abaixo."}
              </p>
              {k.blocked_at ? <button className="btn sm primary" disabled={busy} onClick={() => block(false)}>Liberar a gestão</button>
                : askBlock ? (
                  <div className="row-left gap-8 fw">
                    <input className="input" placeholder="Motivo (o franqueado vai ver)" value={blockNote} onChange={(e) => setBlockNote(e.target.value)} aria-label="Motivo da trava" />
                    <button className="btn sm danger" disabled={busy || !blockNote.trim()} onClick={() => block(true)}>Travar agora</button>
                    <button className="linkbtn small-up" onClick={() => setAskBlock(false)}>cancelar</button>
                  </div>
                ) : <button className="btn sm" onClick={() => setAskBlock(true)}>Travar a gestão na mão</button>}
            </section>

            <section className="card">
              <div className="row"><h3>Passos para abrir</h3><strong>{checklistProgress(p.checklist)}%</strong></div>
              <div className="share"><i style={{ width: `${Math.max(2, checklistProgress(p.checklist))}%` }} /></div>
              <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 6 }}>
                {p.checklist.map((c) => (
                  <li key={c.key} className="row-left gap-8">
                    <Ico name={c.done ? "pronto" : "circulo"} size={16} className={c.done ? "t-ok" : "t-muted"} />
                    <span>{c.label}</span>{c.detail ? <span className="muted small-up">· {c.detail}</span> : null}
                  </li>
                ))}
              </ul>
              <div className="form-grid">
                <label>Mínimo de lojas ativas para abrir<input className="input" inputMode="numeric" value={form.min_stores} onChange={(e) => set({ min_stores: e.target.value })} /></label>
                <label>Mínimo de entregadores para abrir<input className="input" inputMode="numeric" value={form.min_partners} onChange={(e) => set({ min_partners: e.target.value })} /></label>
              </div>
              <p className="muted small-up">Cadastrada em {dayBr(p.created_at)} · primeiro pedido {p.first_order_at ? `em ${dayBr(p.first_order_at)}` : "ainda não"}</p>
            </section>

            <section className="card">
              <h3>Dados, contrato e meta</h3>
              <div className="form-grid">
                <label>Cidade<input className="input" value={form.name} onChange={(e) => set({ name: e.target.value })} /></label>
                <label>Estado (UF)<input className="input" value={form.state} maxLength={2} onChange={(e) => set({ state: e.target.value.toUpperCase() })} /></label>
                <label>População<input className="input" inputMode="numeric" value={form.population} onChange={(e) => set({ population: e.target.value })} placeholder="Ex.: 14000" /></label>
                <label>Meta de faturamento do mês (R$)<input className="input" inputMode="decimal" value={form.goal} onChange={(e) => set({ goal: e.target.value })} placeholder="Ex.: 50.000,00" /></label>
                <label>Início do contrato<input className="input" type="date" value={form.contract_start} onChange={(e) => set({ contract_start: e.target.value })} /></label>
                <label>Fim do contrato<input className="input" type="date" value={form.contract_end} onChange={(e) => set({ contract_end: e.target.value })} /></label>
              </div>
              {goal ? <p className="muted small-up">Meta: {goal.pct}% feita · no ritmo de hoje fecha o mês em {formatBRL(goal.projected_cents)} ({goal.pace >= 100 ? "em dia" : `${goal.pace}% do ritmo`}).</p> : null}
              <label>Observações da rede (o franqueado não vê)<textarea className="input" rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
            </section>

            <section className="card">
              <h3>O que o franqueado pode fazer sozinho</h3>
              {check("can_add_stores", "Cadastrar loja nova", "Desligado, só a rede cadastra loja nesta cidade.")}
              {check("can_coupons", "Criar e ligar cupom da operação", "Cupom da própria loja continua com a loja.")}
              {check("can_campaigns", "Criar e ligar campanhas", "Notificação, WhatsApp e e-mail para clientes.")}
              {check("can_banners", "Criar e ligar banners do app", "")}
              {check("can_team", "Colocar gente nova na equipe da cidade", "")}
              <div className="form-grid">
                <label>Máximo de lojas (vazio = sem limite)<input className="input" inputMode="numeric" value={form.max_stores} onChange={(e) => set({ max_stores: e.target.value })} /></label>
                <label>Desconto máximo do cupom (%)<input className="input" inputMode="decimal" value={form.coupon_max} onChange={(e) => set({ coupon_max: e.target.value })} placeholder="vazio = sem teto" /></label>
                <label>Comissão mínima das lojas (%)<input className="input" inputMode="decimal" value={form.commission_min} onChange={(e) => set({ commission_min: e.target.value })} placeholder="vazio = sem piso" /></label>
                <label>Comissão máxima das lojas (%)<input className="input" inputMode="decimal" value={form.commission_max} onChange={(e) => set({ commission_max: e.target.value })} placeholder="vazio = sem teto" /></label>
              </div>
              <h3 className="mt-8">Royalties atrasados</h3>
              <div className="form-grid">
                <label>Quando vencer
                  <select className="input" value={form.block_mode} onChange={(e) => set({ block_mode: e.target.value as Form["block_mode"] })}>
                    <option value="limitar">Travar a gestão sozinho</option>
                    <option value="avisar">Só avisar (a rede trava na mão)</option>
                  </select>
                </label>
                <label>Dias de tolerância depois do vencimento<input className="input" inputMode="numeric" value={form.grace_days} onChange={(e) => set({ grace_days: e.target.value })} /></label>
                <label>Mensalidade de suporte (R$)<input className="input" inputMode="decimal" value={form.support} onChange={(e) => set({ support: e.target.value })} placeholder="200,00" /></label>
              </div>
              <p className="muted small-up">Royalties: {pctText(p.royalty_bp)} do vendido, mais a mensalidade de suporte enquanto a cidade estiver aberta, no mesmo boleto. Vencem todo dia {p.royalty_due_day} do mês seguinte (muda em Cidade › Taxas e regras); se a cobrança sair depois disso, vence 5 dias depois de gerada. Com 0 dias de tolerância, trava no dia seguinte ao vencimento.</p>
            </section>

            <section className="card">
              <div className="row"><h3>Royalties</h3><button className="btn sm" disabled={busy} onClick={closeLastMonth}>Gerar cobrança do mês passado</button></div>
              {p.royalties.length === 0 ? <p className="muted small-up">Nenhuma cobrança ainda. Todo dia 1º o sistema fecha o mês anterior sozinho.</p> : (
                <div className="table-wrap"><table className="table fs-sm" aria-label="Royalties da cidade">
                  <thead><tr><th>Mês</th><th>A pagar</th><th>Vence</th><th>Situação</th><th /></tr></thead>
                  <tbody>
                    {p.royalties.map((r) => (
                      <tr key={r.id}>
                        <td className="nowrap">{monthBr(r.month)}<div className="muted small-up">vendeu {formatBRL(r.sold_cents)}</div></td><td className="nowrap"><strong>{formatBRL(r.amount_cents)}</strong><div className="muted small-up">{formatBRL(r.royalty_cents)} de {pctText(r.royalty_bp)}{r.support_cents ? ` + ${formatBRL(r.support_cents)} suporte` : ""}</div></td>
                        <td>{dayBr(r.due_date)}{r.overdue ? <div className="error small-up m-0">vencida</div> : null}</td>
                        <td><span className="tag" data-tone={STATUS[r.status].tone}>{STATUS[r.status].label}</span>{r.note ? <div className="muted small-up">{r.note}</div> : null}</td>
                        <td>
                          {r.status === "aberta" ? (
                            forgive?.id === r.id ? (
                              <span className="row-left gap-4 fw">
                                <input className="input" placeholder="Motivo" value={forgive.note} onChange={(e) => setForgive({ id: r.id, note: e.target.value })} aria-label="Motivo de perdoar" />
                                <button className="btn sm" disabled={busy || !forgive.note.trim()} onClick={() => mark(r.id, "perdoada", forgive.note)}>Perdoar</button>
                              </span>
                            ) : (
                              <span className="d-grid gap-4" style={{ justifyItems: "center" }}>
                                <button className="btn sm primary" disabled={busy} onClick={() => mark(r.id, "paga")}>Recebi</button>
                                <button className="linkbtn small-up" onClick={() => setForgive({ id: r.id, note: "" })}>perdoar</button>
                              </span>
                            )
                          ) : <button className="linkbtn small-up" disabled={busy} onClick={() => mark(r.id, "aberta")}>desfazer</button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              )}
              <p className="muted small-up">Por enquanto a baixa é na mão. Quando a chave do Asaas estiver no cofre, dá para mandar boleto ou Pix e dar baixa sozinho.</p>
            </section>

            <section className="card">
              <h3>Equipe da cidade</h3>
              {p.team.length === 0 ? <p className="muted small-up">Sem franqueado com acesso.</p> : (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {p.team.map((t, n) => <li key={n}>{t.name ?? "Sem nome"} · {t.role === "cidade_admin" ? "franqueado" : "operador"} {t.phone ? <span className="muted small-up">{t.phone}</span> : null}</li>)}
                </ul>
              )}
            </section>

            <section className="card">
              <h3>Histórico</h3>
              {history.length === 0 ? <p className="muted small-up">Nada mudou ainda.</p> : (
                <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 6 }}>
                  {history.map((h, n) => <li key={n}><span className="muted small-up">{new Date(h.at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })} · {h.who}</span><br />{changeText(h)}</li>)}
                </ul>
              )}
            </section>
            {dirty ? (
              <div className="city-file-save"><span className="muted">Você mudou a ficha.</span>
                <span className="row-left gap-8"><button className="btn" disabled={busy} onClick={() => setForm(toForm(p))}>Desfazer</button>
                  <button className="btn primary" disabled={busy} onClick={save}>{busy ? "Salvando…" : "Salvar ficha e limites"}</button></span></div>
            ) : null}
          </>
        )}
      </aside>
    </div>
  );
}
