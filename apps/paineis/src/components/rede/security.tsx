"use client";

import { Loading } from "@/components/ui";
import { useCallback, useEffect, useState } from "react";
import { TwoFactorCard } from "@/components/two-factor";
import { plural } from "@app/shared";
import { getSupabase } from "@/lib/supabase";
import { askConfirm } from "@/lib/ask";

type Person = { id: string; name: string; role: string; city: string | null; has_factor: boolean };
type Data = { required: boolean; me: string; people: Person[] };
const ROLE: Record<string, string> = { rede_admin: "Rede", cidade_admin: "Franqueado", cidade_operador: "Operador" };
const clean = (name: string) => name.replace(/\s*\(teste\)\s*/i, "").trim();

/** Segurança da rede: segundo fator da própria conta, exigir de toda a equipe e zerar o de quem perdeu o celular. */
export function NetworkSecurity() {
  const [data, setData] = useState<Data | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [reset, setReset] = useState<Person | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(() => {
    getSupabase().rpc("network_two_factor").then(({ data: d, error }) => {
      if (error) setMsg({ ok: false, text: error.message }); else setData(d as unknown as Data);
    });
  }, []);
  useEffect(() => { load(); }, [load]);

  const setRequired = async (required: boolean) => {
    const missing = data ? data.people.filter((p) => !p.has_factor).length : 0;
    if (required && !(await askConfirm(missing
      ? `${plural(missing, "conta da equipe ainda não tem", "contas da equipe ainda não têm")} o segundo fator. O cadastro vai ser pedido no próximo acesso para continuar usando o painel.`
      : "Exigir o segundo fator de todas as contas da cidade e da rede?", { title: "Exigir o segundo fator?", ok: "Exigir de todos" }))) return;
    setBusy(true);
    const { error } = await getSupabase().rpc("network_set_two_factor", { required });
    setBusy(false);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: required ? "Pronto: o segundo fator passou a ser exigido de toda a equipe." : "A exigência foi desligada. Quem já cadastrou continua usando." });
    load();
  };

  const doReset = async () => {
    if (!reset) return;
    setBusy(true);
    const { error } = await getSupabase().rpc("network_reset_two_factor", { person: reset.id, reason: reason.trim() });
    setBusy(false);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: `Segundo fator de ${clean(reset.name)} zerado. A pessoa cadastra de novo no próximo acesso.` });
    if (!error) { setReset(null); setReason(""); }
    load();
  };

  return (
    <>
      <TwoFactorCard />
      <section className="card stack" aria-label="Segundo fator da equipe">
        <h2>Segundo fator da equipe</h2>
        <p className="muted small-up">Vale para as contas da rede, dos franqueados e dos operadores das cidades. Lojas, entregadores e clientes não precisam.</p>
        {!data ? <Loading kind="table" /> : (
          <>
            <div className="row-left">
              <strong>{data.required ? "Exigido de todos" : "Opcional (cada um ativa na própria conta)"}</strong>
              <button className={data.required ? "btn sm" : "btn primary sm"} disabled={busy} onClick={() => setRequired(!data.required)}>
                {data.required ? "Deixar opcional" : "Exigir de todos"}
              </button>
            </div>
            <table className="table">
              <thead><tr><th>Pessoa</th><th>Função</th><th>Cidade</th><th>Segundo fator</th><th></th></tr></thead>
              <tbody>
                {data.people.map((p) => (
                  <tr key={`${p.id}-${p.role}-${p.city}`}>
                    <td><strong>{clean(p.name)}</strong></td><td>{ROLE[p.role] ?? p.role}</td><td>{p.city ?? "Todas"}</td>
                    <td>{p.has_factor ? <span className="ok-text">Ativo</span> : <span className={data.required ? "error-text" : "muted"}>Não cadastrou</span>}</td>
                    <td>{p.has_factor && p.id !== data.me ? <button className="btn sm" onClick={() => { setReset(p); setReason(""); setMsg(null); }}>Zerar</button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {reset ? (
          <div className="stack">
            <p>Zerar o segundo fator de <strong>{clean(reset.name)}</strong>? Faça isso só depois de confirmar que é a pessoa mesmo (por ligação ou pessoalmente). Ela sai de todos os aparelhos.</p>
            <label className="field">Motivo
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: trocou de celular" maxLength={200} />
            </label>
            <div className="row-left">
              <button className="btn primary sm" disabled={busy || reason.trim().length < 5} onClick={doReset}>Zerar</button>
              <button className="btn sm" disabled={busy} onClick={() => setReset(null)}>Cancelar</button>
            </div>
          </div>
        ) : null}
        {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
      </section>
    </>
  );
}
