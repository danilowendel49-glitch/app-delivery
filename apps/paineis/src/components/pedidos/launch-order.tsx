"use client";

// Lançar pedido (cliente ligou ou chamou no WhatsApp), como o "Lançar Pedido" do painel antigo:
// loja, telefone e nome do cliente, entrega ou retirada, bairro (a taxa vem sozinha), endereço,
// valor, forma de pagamento, troco, se tem bebida e o que o cliente pediu.
import { formatBRL, normalizePhoneBR, typePhoneBR } from "@app/shared";
import { useEffect, useState } from "react";
import { CentsInput } from "@/components/loja/money-input";
import { askConfirm } from "@/lib/ask";
import { getSupabase } from "@/lib/supabase";

/** Acima disso, pergunta antes de lançar (evita "4000" virar R$ 4.000,00 sem querer). */
const HIGH_VALUE_CENTS = 50_000;

type Hood = { id: string; name: string; delivery_fee_cents: number };
const PAYS = [
  { id: "dinheiro_entrega", label: "Dinheiro na entrega" },
  { id: "cartao_entrega", label: "Maquininha na entrega" },
  { id: "pix_loja", label: "Pix já pago direto à loja" },
] as const;

export function LaunchOrderForm({ cityId, stores, fixedStoreId, onDone, onCancel }: {
  cityId: string;
  stores?: { id: string; name: string }[];
  fixedStoreId?: string;
  onDone: (r: { order_id: string; number: number; status: string }) => void;
  onCancel: () => void;
}) {
  const [hoods, setHoods] = useState<Hood[]>([]);
  const [storeId, setStoreId] = useState(fixedStoreId ?? "");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<"entrega" | "retirada">("entrega");
  const [hood, setHood] = useState("");
  const [street, setStreet] = useState("");
  const [number, setNumber] = useState("");
  const [noNumber, setNoNumber] = useState(false);
  const [complement, setComplement] = useState("");
  const [reference, setReference] = useState("");
  const [value, setValue] = useState<number | null>(null);
  const [fee, setFee] = useState<number | null>(null);
  const [pay, setPay] = useState<(typeof PAYS)[number]["id"]>("dinheiro_entrega");
  const [change, setChange] = useState<number | null>(null);
  const [drink, setDrink] = useState(false);
  const [notes, setNotes] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSupabase().rpc("city_neighborhoods", { city: cityId }).then(({ data }) => setHoods((data as unknown as Hood[]) ?? []));
  }, [cityId]);

  const chosen = hoods.find((h) => h.id === hood);
  const deliveryFee = type === "entrega" ? (fee ?? chosen?.delivery_fee_cents ?? 0) : 0;
  const total = (value ?? 0) + deliveryFee;
  const phoneOk = normalizePhoneBR(phone) !== null;
  const ready = !!storeId && phoneOk && (value ?? 0) > 0 && (type === "retirada" || (!!hood && street.trim().length > 0 && (noNumber || number.trim().length > 0))) && notes.trim().length > 0;

  const submit = async () => {
    if ((value ?? 0) >= HIGH_VALUE_CENTS) {
      const ok = await askConfirm(`O valor dos produtos ficou em ${formatBRL(value ?? 0)}. Está certo?`, {
        title: "Conferir o valor", ok: "Sim, lançar", cancel: "Corrigir",
      });
      if (!ok) return;
    }
    setBusy(true);
    setError(null);
    const { data, error: e } = await getSupabase().rpc("launch_order", {
      store: storeId, phone, full_name: name, type,
      neighborhood: type === "entrega" ? hood : undefined,
      street: type === "entrega" ? street : undefined, number: noNumber ? "S/N" : number || undefined,
      complement: complement || undefined, reference: reference || undefined,
      subtotal_cents: value ?? 0, delivery_fee_cents: type === "entrega" ? deliveryFee : undefined,
      payment_method: pay, change_for_cents: pay === "dinheiro_entrega" ? change ?? undefined : undefined,
      has_drink: drink, notes, confirmed: fixedStoreId ? true : confirmed,
    });
    setBusy(false);
    if (e) return setError(e.message);
    onDone(data as unknown as { order_id: string; number: number; status: string });
  };

  return (
    <div className="form launch-form">
      {!fixedStoreId ? (
        <label className="field">Loja
          <select className="input" value={storeId} onChange={(e) => setStoreId(e.target.value)} aria-label="Loja">
            <option value="">Escolha a loja…</option>
            {(stores ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      ) : null}
      <div className="fields-2">
        <label className="field">Telefone do cliente
          <input value={phone} onChange={(e) => setPhone(typePhoneBR(e.target.value))} placeholder="(DDD) 99999-0000" inputMode="tel" aria-label="Telefone do cliente" />
          {phone.replace(/\D/g, "").length >= 10 && !phoneOk ? <span className="error-text small-up">Confira o número: DDD + 8 ou 9 dígitos</span> : null}
        </label>
        <label className="field">Nome do cliente
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Como ele se chama" aria-label="Nome do cliente" />
        </label>
      </div>
      <div className="seg">
        <button type="button" className={type === "entrega" ? "on" : ""} onClick={() => setType("entrega")}>Entrega</button>
        <button type="button" className={type === "retirada" ? "on" : ""} onClick={() => setType("retirada")}>Retirada no balcão</button>
      </div>
      {type === "entrega" ? (
        <>
          <div className="fields-2">
            <label className="field">Bairro
              <select className="input" value={hood} onChange={(e) => { setHood(e.target.value); setFee(null); }} aria-label="Bairro">
                <option value="">Escolha o bairro…</option>
                {hoods.map((h) => <option key={h.id} value={h.id}>{h.name} · {formatBRL(h.delivery_fee_cents)}</option>)}
              </select>
            </label>
            <label className="field">Rua
              <input value={street} onChange={(e) => setStreet(e.target.value)} aria-label="Rua" />
            </label>
          </div>
          <div className="fields-3">
            <label className="field">Número
              <input value={noNumber ? "" : number} disabled={noNumber} onChange={(e) => setNumber(e.target.value)} placeholder={noNumber ? "Sem número" : ""} inputMode="numeric" aria-label="Número" />
              <span className="check small-up"><input type="checkbox" checked={noNumber} onChange={(e) => setNoNumber(e.target.checked)} aria-label="Sem número" /> Sem número</span>
            </label>
            <label className="field">Complemento<input value={complement} onChange={(e) => setComplement(e.target.value)} aria-label="Complemento" /></label>
            <label className="field">Referência<input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Ex.: portão azul" aria-label="Referência" /></label>
          </div>
        </>
      ) : null}
      <label className="field">O que o cliente pediu (vai na comanda)
        <textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex.: 2 X-Tudo, 1 Coca 2 L, sem cebola" aria-label="O que o cliente pediu" />
      </label>
      <div className="fields-3">
        <label className="field">Valor dos produtos<CentsInput value={value} onChange={setValue} label="Valor dos produtos" />
          <span className="muted small-up">Sem a taxa de entrega. Digite só números: 4590 = 45,90</span>
        </label>
        {type === "entrega" ? (
          <label className="field">Taxa de entrega<CentsInput value={fee ?? chosen?.delivery_fee_cents ?? null} onChange={setFee} label="Taxa de entrega" /></label>
        ) : <div />}
        <div className="field"><span>Total</span><strong className="launch-total">{formatBRL(total)}</strong></div>
      </div>
      <div className="fields-2">
        <label className="field">Pagamento
          <select className="input" value={pay} onChange={(e) => setPay(e.target.value as typeof pay)} aria-label="Pagamento">
            {PAYS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        {pay === "dinheiro_entrega" ? (
          <label className="field">Troco para (opcional)<CentsInput value={change} onChange={setChange} placeholder="Sem troco" label="Troco para" /></label>
        ) : <div />}
      </div>
      <label className="check"><input type="checkbox" checked={drink} onChange={(e) => setDrink(e.target.checked)} /> Tem bebida (o entregador leva separado)</label>
      {!fixedStoreId ? (
        <label className="check"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> Já combinei com a loja (entra direto em preparo e imprime)</label>
      ) : <p className="muted small-up">O pedido entra direto em preparo e vai para a impressora.</p>}
      {error ? <p className="error">{error}</p> : null}
      <div className="row-left">
        <button className="btn" onClick={onCancel}>Voltar</button>
        <button className="btn primary" disabled={!ready || busy} onClick={submit}>{busy ? "Lançando…" : `Lançar pedido · ${formatBRL(total)}`}</button>
      </div>
    </div>
  );
}
