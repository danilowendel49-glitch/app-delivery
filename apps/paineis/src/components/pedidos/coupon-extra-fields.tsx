"use client";

// Regras extras do cupom (cidade e loja): formas de pagamento, entrega ou retirada, dias e horário e,
// só no cupom da cidade, segmentos. Vazio quer dizer "sem restrição".
import { APP_PAYMENT_METHODS, WEEKDAYS_SHORT, type CouponExtraRules } from "@app/shared";

export function CouponExtraFields({ value, onChange, segments }: {
  value: CouponExtraRules; onChange: (next: CouponExtraRules) => void;
  /** Segmentos da cidade. Sem a lista (cupom da loja), a regra de segmento não aparece. */
  segments?: { id: string; name: string }[];
}) {
  const toggle = <T,>(list: T[] | null | undefined, item: T) => ((list ?? []).includes(item) ? (list ?? []).filter((x) => x !== item) : [...(list ?? []), item]);
  const type = (value.order_types ?? []).length === 1 ? value.order_types![0]! : "";
  return (
    <div className="stack">
      <strong>Onde e quando o cupom vale</strong>
      <div className="field">Formas de pagamento
        <div className="quick" role="group" aria-label="Formas de pagamento do cupom">
          {APP_PAYMENT_METHODS.map(([k, label]) => {
            const on = (value.payment_methods ?? []).includes(k);
            return <button key={k} type="button" className={`chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => onChange({ ...value, payment_methods: toggle(value.payment_methods, k) })}>{label}</button>;
          })}
        </div>
        <span className="muted small-up">Nenhuma marcada = vale em todas.</span>
      </div>
      <label className="field">Tipo de pedido
        <select value={type} onChange={(e) => onChange({ ...value, order_types: e.target.value ? [e.target.value] : [] })} aria-label="Tipo de pedido do cupom">
          <option value="">Entrega e retirada</option>
          <option value="entrega">Só entrega</option>
          <option value="retirada">Só retirada no balcão</option>
        </select>
      </label>
      {segments && segments.length > 0 ? (
        <div className="field">Segmentos
          <div className="quick" role="group" aria-label="Segmentos do cupom">
            {segments.map((g) => {
              const on = (value.segment_ids ?? []).includes(g.id);
              return <button key={g.id} type="button" className={`chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => onChange({ ...value, segment_ids: toggle(value.segment_ids, g.id) })}>{g.name}</button>;
            })}
          </div>
          <span className="muted small-up">Nenhum marcado = vale em todos os segmentos.</span>
        </div>
      ) : null}
      <div className="field">Dias da semana
        <div className="quick" role="group" aria-label="Dias da semana do cupom">
          {WEEKDAYS_SHORT.map((name, d) => {
            const on = (value.weekdays ?? []).includes(d);
            return <button key={name} type="button" className={`chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => onChange({ ...value, weekdays: toggle(value.weekdays, d) })}>{name}</button>;
          })}
        </div>
        <span className="muted small-up">Nenhum marcado = todos os dias.</span>
      </div>
      <div className="fields-2">
        <label className="field">Das<input className="input" type="time" value={value.from_time ?? ""} onChange={(e) => onChange({ ...value, from_time: e.target.value || null })} aria-label="Cupom vale a partir das" /></label>
        <label className="field">Até<input className="input" type="time" value={value.to_time ?? ""} onChange={(e) => onChange({ ...value, to_time: e.target.value || null })} aria-label="Cupom vale até as" /></label>
      </div>
      <span className="muted small-up">Horário em branco = o dia todo. Se termina depois da meia-noite, coloque a hora final menor que a inicial.</span>
    </div>
  );
}
