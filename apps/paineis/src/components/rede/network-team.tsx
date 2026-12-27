"use client";

import { Loading } from "@/components/ui";
import { cityScreensText, formatBRL } from "@app/shared";
import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { askConfirm } from "@/lib/ask";

type Admin = { role_id: string; name: string | null; phone_end: string; me: boolean };
type Person = { role_id: string; name: string | null; role: "cidade_admin" | "cidade_operador"; phone_end: string; screens: string[] };
type Team = { admins: Admin[]; cities: { city_id: string; city: string; people: Person[] }[] };
type Defaults = { store_share_bp: number; valid_days: number | null; min_order_cents: number; usage_limit: number | null };

const digits = (v: string) => v.replace(/\D/g, "");

/** Usuários da rede, quem tem acesso em cada cidade e o padrão de cupom que as cidades recebem. */
export function NetworkTeam() {
  const db = getSupabase();
  const [team, setTeam] = useState<Team | null>(null);
  const [phone, setPhone] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ share: "0", days: "", min: "", limit: "" });

  const load = useCallback(async () => {
    const [t, d] = await Promise.all([db.rpc("network_team"), db.rpc("coupon_defaults")]);
    if (t.error) return setMsg({ ok: false, text: t.error.message });
    setTeam(t.data as unknown as Team);
    const c = d.data as unknown as Defaults | null;
    if (c) setForm({
      share: String(c.store_share_bp / 100).replace(".", ","), days: c.valid_days ? String(c.valid_days) : "",
      min: c.min_order_cents ? formatBRL(c.min_order_cents).replace(/^R\$\s*/, "") : "", limit: c.usage_limit ? String(c.usage_limit) : "",
    });
  }, [db]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial
    void load();
  }, [load]);

  if (!team) return msg ? <p className="error">{msg.text}</p> : <Loading kind="page" />;

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>, done: string) => {
    setBusy(true);
    setMsg(null);
    const { error } = await fn();
    setBusy(false);
    if (error) return setMsg({ ok: false, text: error.message });
    setMsg({ ok: true, text: done });
    await load();
  };

  const share = Number(form.share.replace(",", "."));
  const minCents = form.min.trim() ? Math.round(Number(form.min.replace(/\./g, "").replace(",", ".")) * 100) : 0;
  const couponOk = Number.isFinite(share) && share >= 0 && share <= 100 && Number.isFinite(minCents) && minCents >= 0;

  return (
    <>
      {msg ? <p className={msg.ok ? "muted" : "error"} role="status">{msg.text}</p> : null}
      <section className="card stack" aria-label="Usuários da rede">
        <h2 className="mt-0">Usuários da rede</h2>
        <p className="muted">Quem entra neste painel vê e muda tudo, em todas as cidades. Coloque só pessoas de confiança.</p>
        <table className="table" data-testid="network-admins">
          <thead><tr><th>Pessoa</th><th>Telefone</th><th /></tr></thead>
          <tbody>
            {team.admins.map((a) => (
              <tr key={a.role_id}><td><strong>{a.name ?? "Sem nome"}</strong>{a.me ? " (você)" : ""}</td><td>final {a.phone_end}</td>
                <td className="num">{a.me ? null : (
                  <button className="btn sm danger" disabled={busy} onClick={async () => {
                    if (await askConfirm(`Tirar ${a.name ?? "esta pessoa"} da rede? Ela perde o acesso a este painel na hora.`, { ok: "Tirar da rede", danger: true })) void run(() => db.rpc("network_remove_admin", { role_id: a.role_id }), "Usuário tirado da rede.");
                  }}>Tirar</button>
                )}</td></tr>
            ))}
          </tbody>
        </table>
        <div className="row-left fw">
          <input className="input" inputMode="tel" placeholder="Telefone com DDD" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Telefone do novo usuário da rede" style={{ width: 220 }} />
          <button className="btn primary sm" disabled={busy || digits(phone).length < 10} onClick={async () => {
            if (await askConfirm("Quem usa este telefone vai ver e mudar tudo da rede, em todas as cidades.", { title: "Dar acesso total à rede?", ok: "Dar acesso" })) void run(async () => { const r = await db.rpc("network_add_admin", { phone }); if (!r.error) setPhone(""); return r; }, "Usuário colocado na rede.");
          }}>Colocar na rede</button>
        </div>
        <p className="muted small-up m-0">A pessoa precisa já ter entrado no app uma vez com esse telefone. Toda entrada e saída fica no registro de alterações.</p>
      </section>

      <section className="card stack" aria-label="Acessos por cidade">
        <h2 className="mt-0">Acessos por cidade</h2>
        <table className="table" data-testid="network-city-people">
          <thead><tr><th>Cidade</th><th>Pessoa</th><th>Papel</th><th>Telas</th><th /></tr></thead>
          <tbody>
            {team.cities.flatMap((c) => c.people.length === 0
              ? [<tr key={c.city_id}><td>{c.city}</td><td colSpan={4} className="muted">Ninguém com acesso ainda.</td></tr>]
              : c.people.map((p, i) => (
                <tr key={p.role_id}>
                  <td>{i === 0 ? c.city : ""}</td>
                  <td><strong>{p.name ?? "Sem nome"}</strong> <span className="muted small-up">final {p.phone_end}</span></td>
                  <td>{p.role === "cidade_admin" ? "Franqueado" : p.screens.length ? "Subgerente" : "Operador"}</td>
                  <td>{p.role === "cidade_admin" ? "Tudo" : cityScreensText(p.screens)}</td>
                  <td className="num"><button className="btn sm danger" disabled={busy} onClick={async () => {
                    if (await askConfirm(`${p.name ?? "Esta pessoa"} deixa de entrar no painel de ${c.city} na hora.`, { title: "Tirar o acesso?", ok: "Tirar acesso", danger: true })) void run(() => db.rpc("network_remove_city_member", { role_id: p.role_id }), "Acesso tirado.");
                  }}>Tirar</button></td>
                </tr>
              )))}
          </tbody>
        </table>
      </section>

      <section className="card stack" aria-label="Padrão de cupom">
        <h2 className="mt-0">Padrão de cupom</h2>
        <p className="muted">O cupom novo da cidade já abre preenchido assim. A cidade ainda pode mudar em cada cupom. Cupons que já existem não mudam.</p>
        <div className="row-left" style={{ flexWrap: "wrap", alignItems: "end" }}>
          <label className="field" style={{ width: 190 }}>Parte do desconto paga pela loja (%)
            <input className="input" inputMode="decimal" value={form.share} onChange={(e) => setForm({ ...form, share: e.target.value.replace(/[^\d.,]/g, "") })} aria-label="Parte da loja no cupom" />
          </label>
          <label className="field" style={{ width: 170 }}>Validade (dias)
            <input className="input" inputMode="numeric" placeholder="sem prazo" value={form.days} onChange={(e) => setForm({ ...form, days: digits(e.target.value).slice(0, 3) })} aria-label="Validade padrão do cupom em dias" />
          </label>
          <label className="field" style={{ width: 170 }}>Pedido mínimo (R$)
            <input className="input" inputMode="decimal" placeholder="sem mínimo" value={form.min} onChange={(e) => setForm({ ...form, min: e.target.value.replace(/[^\d.,]/g, "") })} aria-label="Pedido mínimo padrão do cupom" />
          </label>
          <label className="field" style={{ width: 170 }}>Limite de usos
            <input className="input" inputMode="numeric" placeholder="sem limite" value={form.limit} onChange={(e) => setForm({ ...form, limit: digits(e.target.value).slice(0, 7) })} aria-label="Limite de usos padrão do cupom" />
          </label>
          <button className="btn primary sm" disabled={busy || !couponOk} onClick={() => run(() => db.rpc("network_save_coupon_defaults", {
            store_share_bp: Math.round(share * 100), valid_days: (form.days ? Number(form.days) : null) as number, min_order_cents: minCents, usage_limit: (form.limit ? Number(form.limit) : null) as number,
          }), "Padrão de cupom salvo.")}>Salvar padrão</button>
        </div>
      </section>
    </>
  );
}
