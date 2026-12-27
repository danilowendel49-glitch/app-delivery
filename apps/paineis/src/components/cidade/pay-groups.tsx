"use client";

// Lojas pagas juntas num mesmo Pix (lote 10, vindo do MD Financeiro). Regra do Danilo (22/12):
// a dívida de uma loja do grupo desconta do que as outras recebem. A cidade faz um Pix só com o saldo
// (ou recebe um Pix só, se o grupo ficou devendo) e confirma aqui.
import { groupSettlement } from "@app/shared";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { Drawer } from "../loja/product-editor";
import { brl } from "./city-context";
import { askConfirm } from "@/lib/ask";

export type PayGroup = { id: string; name: string; pix_key: string | null; pix_holder: string | null; store_ids: string[] };
type Row = { id: string; store_id?: string; name: string; amount_cents: number; status: string; period_end?: string };

export function usePayGroups(cityId: string, version: number) {
  const [groups, setGroups] = useState<PayGroup[]>([]);
  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_pay_groups", { city: cityId }).then(({ data }) => { if (active) setGroups((data ?? []) as unknown as PayGroup[]); });
    return () => { active = false; };
  }, [cityId, version]);
  return groups;
}

export function PayGroups({ cityId, groups, rows, canPay, closed, onChange }: {
  cityId: string; groups: PayGroup[]; rows: Row[]; canPay: boolean; closed: (r: Row) => boolean; onChange: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<PayGroup | "novo" | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const settle = async (g: PayGroup, ids: string[]) => {
    setBusy(true);
    setError(null);
    const { error: err } = await getSupabase().rpc("city_settle_pay_group", { group_id: g.id, payout_ids: ids });
    setBusy(false);
    if (err) setError(err.message);
    else onChange();
  };
  const copy = async (g: PayGroup, cents: number) => {
    await navigator.clipboard?.writeText(`${g.pix_key ?? ""}\n${(cents / 100).toFixed(2).replace(".", ",")}`).catch(() => undefined);
    setCopied(g.id);
    setTimeout(() => setCopied(null), 2000);
  };

  return (
    <div className="card d-grid gap-8">
      <div className="row">
        <div>
          <h2 className="h2">Lojas pagas juntas</h2>
          <p className="muted small-up">Um Pix só para o grupo. Se uma loja do grupo ficou devendo, o valor sai do que as outras recebem.</p>
        </div>
        {canPay ? <button className="btn sm" onClick={() => setEditing("novo")}>+ Novo grupo</button> : null}
      </div>
      {groups.length === 0 ? <p className="muted empty-note">Nenhum grupo ainda. Use quando o mesmo dono tem várias lojas e recebe tudo numa chave.</p> : null}
      {error ? <p className="error">{error}</p> : null}
      {groups.map((g) => {
        const members = rows.filter((r) => r.store_id && g.store_ids.includes(r.store_id));
        const open = members.filter((r) => r.status === "aguardando_conferencia" && closed(r));
        const waiting = members.filter((r) => r.status === "aguardando_conferencia" && !closed(r));
        const s = groupSettlement(open);
        return (
          <div key={g.id} className="group-box">
            <div className="row">
              <div>
                <strong>{g.name}</strong>
                <div className="muted small-up">{g.store_ids.length} lojas{canPay ? ` · ${g.pix_key ? `Pix ${g.pix_key}${g.pix_holder ? ` (${g.pix_holder})` : ""}` : "sem chave Pix"}` : ""}</div>
              </div>
              {canPay ? <button className="linkbtn small-up" onClick={() => setEditing(g)}>editar grupo</button> : null}
            </div>
            {members.length === 0 ? <p className="muted small-up">Nenhum repasse destas lojas nesta semana.</p> : (
              <ul className="group-list">
                {members.map((r) => (
                  <li key={r.id}><span>{r.name}</span><span className={r.amount_cents < 0 ? "error-text" : ""}>{brl(r.amount_cents)}</span></li>
                ))}
              </ul>
            )}
            {open.length > 0 ? (
              <div className="row">
                <strong className={s.net < 0 ? "error-text" : ""}>
                  {s.net > 0 ? `Pagar ao grupo: ${brl(s.pay)}` : s.net < 0 ? `O grupo deve: ${brl(s.charge)}` : "Saldo zero: as dívidas cobrem os créditos"}
                </strong>
                {canPay ? (
                  <div className="row gap-4">
                    {s.net > 0 && g.pix_key ? <button className="btn sm" onClick={() => copy(g, s.pay)}>{copied === g.id ? "Copiado" : "Copiar chave e valor"}</button> : null}
                    <button className={`btn sm ${s.net < 0 ? "danger" : "primary"}`} disabled={busy} onClick={() => settle(g, open.map((r) => r.id))}>
                      {s.net > 0 ? `Paguei ${brl(s.pay)}` : s.net < 0 ? `Recebi ${brl(s.charge)}` : "Acertar"}
                    </button>
                  </div>
                ) : <span className="muted small-up">só o franqueado</span>}
              </div>
            ) : waiting.length ? <p className="muted small-up">O período de alguma loja ainda não fechou.</p> : null}
          </div>
        );
      })}
      {editing ? <GroupEditor cityId={cityId} group={editing === "novo" ? null : editing} taken={groups.filter((g) => g !== editing).flatMap((g) => g.store_ids)}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChange(); }} /> : null}
    </div>
  );
}

function GroupEditor({ cityId, group, taken, onClose, onSaved }: { cityId: string; group: PayGroup | null; taken: string[]; onClose: () => void; onSaved: () => void }) {
  const [stores, setStores] = useState<{ id: string; name: string }[]>([]);
  const [name, setName] = useState(group?.name ?? "");
  const [pix, setPix] = useState(group?.pix_key ?? "");
  const [holder, setHolder] = useState(group?.pix_holder ?? "");
  const [picked, setPicked] = useState<string[]>(group?.store_ids ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSupabase().from("stores").select("id, name").eq("city_id", cityId).order("name").then(({ data }) => setStores(data ?? []));
  }, [cityId]);

  const save = async (ids: string[]) => {
    setBusy(true);
    setError(null);
    const { error: err } = await getSupabase().rpc("city_save_pay_group", {
      city: cityId, group_id: (group?.id ?? null) as string, name, pix_key: pix, pix_holder: holder, store_ids: ids,
    });
    setBusy(false);
    if (err) setError(err.message);
    else onSaved();
  };

  return (
    <Drawer onClose={onClose}>
      <h2 className="h2">{group ? "Editar grupo" : "Novo grupo de lojas"}</h2>
      <label className="field">Nome do grupo<input value={name} maxLength={80} placeholder="Ex.: Lojas do João" onChange={(e) => setName(e.target.value)} /></label>
      <div className="fields-2">
        <label className="field">Chave Pix do grupo<input value={pix} maxLength={140} onChange={(e) => setPix(e.target.value)} /></label>
        <label className="field">Titular<input value={holder} maxLength={120} onChange={(e) => setHolder(e.target.value)} /></label>
      </div>
      <p className="muted small-up">Confira no app do banco se o titular da chave é o dono das lojas antes de pagar.</p>
      <fieldset className="field" style={{ border: 0, padding: 0 }}>
        <legend>Lojas do grupo (pelo menos 2)</legend>
        {stores.map((s) => (
          <label key={s.id} className="check">
            <input type="checkbox" checked={picked.includes(s.id)} disabled={taken.includes(s.id)}
              onChange={(e) => setPicked(e.target.checked ? [...picked, s.id] : picked.filter((x) => x !== s.id))} />
            {s.name}{taken.includes(s.id) ? <span className="muted small-up"> (já está em outro grupo)</span> : null}
          </label>
        ))}
      </fieldset>
      {error ? <p className="error">{error}</p> : null}
      <div className="row">
        <button className="btn primary" disabled={busy || name.trim().length < 2 || picked.length < 2} onClick={() => save(picked)}>Salvar grupo</button>
        {group ? <button className="btn danger" disabled={busy} onClick={async () => { if (await askConfirm("As lojas voltam a ser pagas uma a uma.", { title: "Desfazer o grupo?", ok: "Desfazer", danger: true })) save([]); }}>Desfazer grupo</button> : null}
      </div>
    </Drawer>
  );
}
