"use client";

// Chuva: um botão liga, por algumas horas, o bônus do entregador por entrega e o acréscimo na taxa do
// cliente. Desliga sozinho quando o tempo acaba. O franqueado define os valores; a central liga e desliga.
import { everyWhileVisible } from "@/lib/poll";
import { Loading } from "@/components/ui";
import { formatBRL } from "@app/shared";
import { useEffect, useState } from "react";
import { MoneyInput } from "@/components/loja/money-input";
import { getSupabase } from "@/lib/supabase";

type Rain = { on: boolean; until: string | null; bonus_cents: number; extra_cents: number; can_switch: boolean; is_admin: boolean };
const hour = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export function RainCard({ cityId }: { cityId: string }) {
  const [rain, setRain] = useState<Rain | null>(null);
  const [hours, setHours] = useState(2);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    const load = () => getSupabase().rpc("city_rain", { city: cityId }).then(({ data, error }) => {
      if (!active) return;
      if (error) setMsg({ ok: false, text: error.message }); else setRain(data as unknown as Rain);
    });
    void load();
    const stopPoll = everyWhileVisible(load, 60_000);
    return () => { active = false; stopPoll(); };
  }, [cityId, version]);

  if (!rain) return <Loading kind="table" />;
  const nothing = rain.bonus_cents === 0 && rain.extra_cents === 0;
  const flip = async (turnOn: boolean) => {
    setBusy(true);
    const { error } = await getSupabase().rpc("city_set_rain", { city: cityId, turn_on: turnOn, hours });
    setBusy(false);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: turnOn ? `Chuva ligada por ${hours} ${hours === 1 ? "hora" : "horas"}. Vale para os pedidos novos.` : "Chuva desligada." });
    setVersion((v) => v + 1);
  };
  const saveValues = async (patch: Partial<Pick<Rain, "bonus_cents" | "extra_cents">>) => {
    const next = { bonus_cents: rain.bonus_cents, extra_cents: rain.extra_cents, ...patch };
    if (next.bonus_cents === rain.bonus_cents && next.extra_cents === rain.extra_cents) return;
    const { error } = await getSupabase().rpc("city_set_rain_values", { city: cityId, bonus_cents: next.bonus_cents, extra_cents: next.extra_cents });
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Valores da chuva salvos." });
    setVersion((v) => v + 1);
  };

  return (
    <section className="card stack" aria-label="Chuva">
      <div className="row">
        <div>
          <strong>{rain.on && rain.until ? `Chuva ligada até ${hour(rain.until)}` : "Chuva desligada"}</strong>
          <div className="muted small-up">Ligada, cada entrega paga {formatBRL(rain.bonus_cents)} a mais para o entregador e o cliente paga {formatBRL(rain.extra_cents)} a mais na taxa de entrega. Vale só para pedidos novos e desliga sozinha.</div>
        </div>
        {rain.can_switch ? (
          rain.on ? <button className="btn" disabled={busy} onClick={() => void flip(false)}>Desligar agora</button> : (
            <span className="row-left">
              <select className="input" aria-label="Por quantas horas" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                {[1, 2, 3, 4, 6, 8, 12].map((h) => <option key={h} value={h}>{h} {h === 1 ? "hora" : "horas"}</option>)}
              </select>
              <button className="btn primary" disabled={busy || nothing} onClick={() => void flip(true)}>Ligar chuva</button>
            </span>
          )
        ) : null}
      </div>
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
      {nothing ? <p className="tip"><strong>Falta definir os valores</strong><span>Com os dois valores em zero, ligar a chuva não muda nada. {rain.is_admin ? "Preencha abaixo." : "Só o franqueado define os valores."}</span></p> : null}
      <div className="row">
        <div><strong>Bônus do entregador por entrega (R$)</strong><div className="muted small-up">Pago pela operação em cada entrega aceita com a chuva ligada.</div></div>
        <span className="input-wrap">{rain.is_admin ? <MoneyInput value={rain.bonus_cents} onChange={(v) => void saveValues({ bonus_cents: v ?? 0 })} label="Bônus do entregador na chuva" /> : formatBRL(rain.bonus_cents)}</span>
      </div>
      <div className="row">
        <div><strong>Acréscimo na taxa do cliente (R$)</strong><div className="muted small-up">Somado à taxa de entrega do bairro. O cliente vê o aviso de chuva antes de pagar.</div></div>
        <span className="input-wrap">{rain.is_admin ? <MoneyInput value={rain.extra_cents} onChange={(v) => void saveValues({ extra_cents: v ?? 0 })} label="Acréscimo do cliente na chuva" /> : formatBRL(rain.extra_cents)}</span>
      </div>
    </section>
  );
}
