"use client";

import { Loading } from "@/components/ui";
import { COUPON_ACTION, PERSONAL_FIELD, PHONE_CHANGE_METHOD, couponChangeLines, normalizePhoneBR, type CouponChange } from "@app/shared";
import { useCallback, useEffect, useState } from "react";
import { TwoFactorCard } from "@/components/two-factor";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";

type CouponEntry = { id: number; at: string; action: string; actor: string; code: string | null; type: string | null; changes: Record<string, CouponChange> | null };
type PhoneEntry = { id: number; at: string; person: string; actor: string; old_phone: string | null; new_phone: string | null; method: string | null; reason: string | null };
type ViewEntry = { id: number; at: string; field: string; actor: string; person: string; order_number: number | null };
type Log = { coupons: CouponEntry[]; phones: PhoneEntry[]; views: ViewEntry[] };

const when = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const clean = (name: string) => name.replace(/\s*\(teste\)\s*/i, "").trim();

/**
 * Troca de telefone pela central, para quem perdeu o número antigo e não consegue receber o código.
 * Só o franqueado faz, com motivo. A pessoa cai de todos os aparelhos e entra de novo com o número novo.
 */
export function ChangePhone({ person, name }: { person: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const valid = normalizePhoneBR(phone) !== null && reason.trim().length >= 5;

  const save = async () => {
    setBusy(true);
    setMsg(null);
    const { error } = await getSupabase().rpc("staff_change_phone", { person, new_phone: phone, reason: reason.trim() });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: error.message });
    setOpen(false);
    setPhone("");
    setReason("");
    setMsg({ ok: true, text: `Telefone trocado. Avise ${name} para entrar no app com o número novo.` });
  };

  if (!open) {
    return (
      <div className="stack">
        <div><button className="btn sm" onClick={() => { setOpen(true); setMsg(null); }}>Trocar telefone desta conta</button></div>
        {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
      </div>
    );
  }
  return (
    <section className="card stack">
      <h2>Trocar telefone de {name}</h2>
      <p className="muted small-up">Use só quando a pessoa perdeu o número antigo. Confira que é ela mesma antes de trocar: quem tiver o número novo passa a entrar na conta. A troca fica registrada na tela Segurança.</p>
      <label className="field">Número novo (com DDD)
        <input inputMode="tel" placeholder="(64) 99999-1234" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </label>
      <label className="field">Motivo
        <input placeholder="Ex.: perdeu o chip, veio na central com documento" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
      </label>
      <div className="row-left">
        <button className="btn primary sm" disabled={busy || !valid} onClick={save}>{busy ? "Trocando…" : "Trocar telefone"}</button>
        <button className="btn sm" disabled={busy} onClick={() => setOpen(false)}>Cancelar</button>
      </div>
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
    </section>
  );
}

/** Segurança: segundo fator da própria conta e, para o franqueado, os registros da cidade. */
export function SecurityPage() {
  const { city, isAdmin } = useCity();
  const [log, setLog] = useState<Log | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!isAdmin) return;
    getSupabase().rpc("city_security_log", { city: city.id }).then(({ data, error: err }) => {
      if (err) setError(err.message); else setLog(data as unknown as Log);
    });
  }, [city.id, isAdmin]);
  useEffect(() => { load(); }, [load]);

  return (
    <>
      <div className="row">
        <div><p className="muted">{city.name} · proteção das contas e dos dados dos clientes</p><h1 className="h1">Segurança</h1></div>
        {isAdmin ? <button className="btn" onClick={load}>Atualizar</button> : null}
      </div>
      <TwoFactorCard />
      {!isAdmin ? <p className="muted">Os registros da cidade aparecem só para o franqueado.</p> : null}
      {error ? <p className="error">{error}</p> : null}
      {isAdmin && !log && !error ? <Loading kind="table" label="Carregando registros…" /> : null}
      {log ? (
        <>
          <section className="card stack">
            <h2>Quem viu telefone de cliente, loja ou entregador</h2>
            <p className="muted small-up">Nos painéis o telefone aparece escondido. Cada vez que alguém aperta “Ver número” ou manda WhatsApp pelo painel, fica uma linha aqui.</p>
            <table className="table">
              <thead><tr><th>Quando</th><th>Quem viu</th><th>De quem</th><th>O quê</th><th>Pedido</th></tr></thead>
              <tbody>
                {log.views.length === 0 ? <tr><td colSpan={5} className="muted">Ninguém consultou ainda.</td></tr> : null}
                {log.views.map((v) => (
                  <tr key={v.id}><td>{when(v.at)}</td><td>{clean(v.actor)}</td><td>{clean(v.person)}</td><td>{PERSONAL_FIELD[v.field] ?? v.field}</td><td>{v.order_number ? `#${v.order_number}` : "—"}</td></tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="card stack">
            <h2>Mudanças em cupons</h2>
            <table className="table">
              <thead><tr><th>Quando</th><th>Quem</th><th>Cupom</th><th>O que mudou</th></tr></thead>
              <tbody>
                {log.coupons.length === 0 ? <tr><td colSpan={4} className="muted td-empty">Nenhuma mudança registrada.</td></tr> : null}
                {log.coupons.map((c) => {
                  const lines = couponChangeLines(c.changes, c.type ?? "valor");
                  return (
                    <tr key={c.id}>
                      <td>{when(c.at)}</td><td>{clean(c.actor)}</td><td><strong>{c.code ?? "—"}</strong></td>
                      <td>{COUPON_ACTION[c.action] ?? c.action}{lines.length ? <ul className="plain-list">{lines.map((l) => <li key={l}>{l}</li>)}</ul> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
          <section className="card stack">
            <h2>Trocas de telefone</h2>
            <p className="muted small-up">Para trocar o telefone de quem perdeu o número antigo, abra a pessoa em Clientes e use “Trocar telefone desta conta”.</p>
            <table className="table">
              <thead><tr><th>Quando</th><th>Conta</th><th>De</th><th>Para</th><th>Como</th><th>Motivo</th></tr></thead>
              <tbody>
                {log.phones.length === 0 ? <tr><td colSpan={6} className="muted td-empty">Nenhuma troca registrada.</td></tr> : null}
                {log.phones.map((p) => (
                  <tr key={p.id}>
                    <td>{when(p.at)}</td><td>{clean(p.person)}</td><td>{p.old_phone ?? "—"}</td><td>{p.new_phone ?? "—"}</td>
                    <td>{PHONE_CHANGE_METHOD[p.method ?? ""] ?? "—"}{p.method === "central" ? ` (${clean(p.actor)})` : ""}</td><td>{p.reason ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      ) : null}
    </>
  );
}
