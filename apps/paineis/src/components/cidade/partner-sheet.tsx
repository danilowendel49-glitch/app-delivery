"use client";

// Ficha do entregador na cidade: endereço, dados da moto e restrições de despacho
// (lojas, formas de pagamento, bairros e máximo próprio de entregas ao mesmo tempo).
import { Loading } from "@/components/ui";
import { PAYMENT_METHOD_LABEL, type PaymentMethod } from "@app/shared";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Named = { id: string; name: string };
type Details = {
  id: string; name: string | null; vehicle: string; vehicle_model: string | null; plate: string | null; vehicle_color: string | null;
  vehicle_year: number | null; address: string | null; city_max_orders: number;
  restrictions: {
    only_store_ids: string[]; blocked_store_ids: string[]; blocked_payment_methods: PaymentMethod[]; only_neighborhood_ids: string[];
    max_orders: number | null; updated_at?: string; updated_by?: string | null;
  };
  stores: Named[]; neighborhoods: Named[];
};
type Form = {
  address: string; vehicle_model: string; plate: string; vehicle_color: string; vehicle_year: string;
  only_store_ids: string[]; blocked_store_ids: string[]; blocked_payment_methods: PaymentMethod[]; only_neighborhood_ids: string[]; max_orders: string;
};
const PAYS: PaymentMethod[] = ["dinheiro_entrega", "cartao_entrega", "pix_online", "cartao_online"];
const clean = (n: string) => n.replace(/\s*\(teste\)/i, "");
const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

function Chips({ label, hint, items, chosen, disabled, onToggle }: {
  label: string; hint: string; items: Named[]; chosen: string[]; disabled: boolean; onToggle: (id: string) => void;
}) {
  return (
    <div className="field">{label}
      <div className="quick" role="group" aria-label={label}>
        {items.map((s) => (
          <button key={s.id} type="button" disabled={disabled} className={`chip${chosen.includes(s.id) ? " on" : ""}`} aria-pressed={chosen.includes(s.id)}
            onClick={() => onToggle(s.id)}>{clean(s.name)}</button>
        ))}
      </div>
      <span className="muted small-up">{hint}</span>
    </div>
  );
}

export function PartnerSheet({ partnerId, isAdmin, onClose }: { partnerId: string; isAdmin: boolean; onClose: () => void }) {
  const [data, setData] = useState<Details | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_partner_details", { partner_id: partnerId }).then(({ data: d, error }) => {
      if (!active) return;
      if (error || !d) return setMsg({ ok: false, text: error?.message ?? "Não deu para abrir a ficha." });
      const x = d as unknown as Details;
      setData(x);
      setForm({
        address: x.address ?? "", vehicle_model: x.vehicle_model ?? "", plate: x.plate ?? "", vehicle_color: x.vehicle_color ?? "",
        vehicle_year: x.vehicle_year ? String(x.vehicle_year) : "",
        only_store_ids: x.restrictions.only_store_ids, blocked_store_ids: x.restrictions.blocked_store_ids,
        blocked_payment_methods: x.restrictions.blocked_payment_methods, only_neighborhood_ids: x.restrictions.only_neighborhood_ids,
        max_orders: x.restrictions.max_orders ? String(x.restrictions.max_orders) : "",
      });
    });
    return () => { active = false; };
  }, [partnerId]);

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setMsg(null);
    const { error } = await getSupabase().rpc("city_save_partner", { partner_id: partnerId, data: form });
    setBusy(false);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Ficha salva. Vale para os próximos pedidos." });
  };

  return (
    <div className="drawer-bg" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label="Ficha do entregador">
        <div className="row"><h2 className="h1">{data ? clean(data.name ?? "Entregador") : "Entregador"}</h2><button className="btn sm" onClick={onClose}>Fechar</button></div>
        {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
        {!data || !form ? (msg ? null : <Loading />) : (
          <>
            {!isAdmin ? <p className="tip"><strong>Só para consulta</strong><span>Operador vê a ficha, mas só o franqueado altera.</span></p> : null}
            <section className="card stack">
              <h2>Dados</h2>
              <label className="field">Endereço<input disabled={!isAdmin} value={form.address} maxLength={200} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Rua, número e bairro" /></label>
              <div className="fields-2">
                <label className="field">Modelo da moto<input disabled={!isAdmin} value={form.vehicle_model} maxLength={60} onChange={(e) => setForm({ ...form, vehicle_model: e.target.value })} placeholder="Ex.: CG 160" /></label>
                <label className="field">Placa<input disabled={!isAdmin} value={form.plate} maxLength={8} onChange={(e) => setForm({ ...form, plate: e.target.value.toUpperCase() })} placeholder="ABC1D23" /></label>
              </div>
              <div className="fields-2">
                <label className="field">Cor<input disabled={!isAdmin} value={form.vehicle_color} maxLength={30} onChange={(e) => setForm({ ...form, vehicle_color: e.target.value })} placeholder="Ex.: preta" /></label>
                <label className="field">Ano<input disabled={!isAdmin} inputMode="numeric" value={form.vehicle_year} maxLength={4} onChange={(e) => setForm({ ...form, vehicle_year: e.target.value.replace(/\D/g, "") })} placeholder="Ex.: 2021" /></label>
              </div>
            </section>
            <section className="card stack">
              <div>
                <h2>Restrições de entrega</h2>
                <p className="muted">Tudo em branco = recebe qualquer pedido da cidade. O despacho automático e a central respeitam o que for marcado aqui.</p>
              </div>
              <Chips label="Só entrega para estas lojas" hint="Nenhuma marcada = todas as lojas." items={data.stores} chosen={form.only_store_ids} disabled={!isAdmin}
                onToggle={(id) => setForm({ ...form, only_store_ids: toggle(form.only_store_ids, id), blocked_store_ids: form.blocked_store_ids.filter((x) => x !== id) })} />
              <Chips label="Não entrega para estas lojas" hint="Use quando a loja e o entregador não podem trabalhar juntos." items={data.stores} chosen={form.blocked_store_ids} disabled={!isAdmin}
                onToggle={(id) => setForm({ ...form, blocked_store_ids: toggle(form.blocked_store_ids, id), only_store_ids: form.only_store_ids.filter((x) => x !== id) })} />
              <Chips label="Não aceita estas formas de pagamento" hint="Ex.: marque Dinheiro para ele não levar pedido pago em dinheiro."
                items={PAYS.map((k) => ({ id: k, name: PAYMENT_METHOD_LABEL[k] }))} chosen={form.blocked_payment_methods} disabled={!isAdmin}
                onToggle={(id) => setForm({ ...form, blocked_payment_methods: toggle(form.blocked_payment_methods, id as PaymentMethod) })} />
              <Chips label="Só entrega nestes bairros" hint="Nenhum marcado = todos os bairros." items={data.neighborhoods} chosen={form.only_neighborhood_ids} disabled={!isAdmin}
                onToggle={(id) => setForm({ ...form, only_neighborhood_ids: toggle(form.only_neighborhood_ids, id) })} />
              <label className="field">Máximo de entregas ao mesmo tempo
                <select disabled={!isAdmin} value={form.max_orders} onChange={(e) => setForm({ ...form, max_orders: e.target.value })} aria-label="Máximo de entregas ao mesmo tempo">
                  <option value="">O da cidade ({data.city_max_orders})</option>
                  {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              {data.restrictions.updated_at ? <p className="muted small-up">Última mudança: {new Date(data.restrictions.updated_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}{data.restrictions.updated_by ? ` por ${clean(data.restrictions.updated_by)}` : ""}</p> : null}
            </section>
            {isAdmin ? <button className="btn primary" disabled={busy} onClick={save}>{busy ? "Salvando…" : "Salvar ficha"}</button> : null}
          </>
        )}
      </aside>
    </div>
  );
}
