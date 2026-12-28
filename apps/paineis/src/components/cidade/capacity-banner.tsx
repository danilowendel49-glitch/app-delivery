"use client";
// Faixa do topo da central no pico: diz a causa (faltam entregadores) em vez de dezenas de avisos soltos,
// e deixa a central ligar, desligar ou deixar no automático o "movimento alto" (prazo maior para o cliente).
import { elapsedText } from "@app/shared";
import { useState } from "react";
import { getSupabase } from "@/lib/supabase";

export type Capacity = {
  waiting: number; waiting_ready: number; oldest_since: string | null;
  free_partners: number; online_partners: number;
  mode: "auto" | "ligado" | "desligado"; until: string | null;
  auto_on: boolean; active: boolean; extra_minutes: number;
  dispatch_when?: "pronto" | "antes" | "aceite"; auto_dispatch?: boolean;
};

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

/** Falta entregador quando há pedido que já pode sair e ninguém livre para todos. */
export function capacityShort(c: Capacity | null): boolean {
  return !!c && c.waiting > 0 && c.waiting > c.free_partners;
}

export function CapacityBanner({ cityId, capacity, now, onChanged, compact = false }: {
  cityId: string; capacity: Capacity | null; now: number; onChanged: (c: Capacity) => void;
  /** No quadro do pico: uma linha só, para não empurrar os pedidos para baixo. */
  compact?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!capacity) return null;
  const short = capacityShort(capacity);
  if (!short && !capacity.active && capacity.mode === "auto") return null;

  const set = async (mode: Capacity["mode"], extra?: number) => {
    setBusy(true);
    setError(null);
    const { data, error: err } = await getSupabase().rpc("city_set_busy", { city: cityId, mode, extra_minutes: extra ?? undefined });
    setBusy(false);
    if (err) return setError(err.message);
    if (data) onChanged(data as unknown as Capacity);
  };

  const waitMin = capacity.oldest_since ? (now - new Date(capacity.oldest_since).getTime()) / 60000 : 0;
  const tone = short ? "danger" : "info";
  return (
    <section className={`capacity-banner ${tone}${compact ? " compact" : ""}`} role="status" aria-live="polite">
      {compact ? (
        <div className="grow">
          <span>
            {short ? <strong>Faltam entregadores: {capacity.waiting} esperando, {capacity.free_partners} {capacity.free_partners === 1 ? "livre" : "livres"}</strong>
              : <strong>Entregadores dando conta</strong>}
            {capacity.active ? <> · clientes veem +{capacity.extra_minutes} min no prazo{capacity.mode === "auto" ? " (sozinho)" : capacity.until ? ` até ${hm.format(new Date(capacity.until))}` : ""}</> : " · prazo normal"}
            {short && waitMin >= 1 ? ` · o mais antigo espera há ${elapsedText(waitMin)}` : ""}
          </span>
          {error ? <div className="error-text small-up">{error}</div> : null}
        </div>
      ) : (
      <div className="grow">
        {short ? (
          <strong>Faltam entregadores: {capacity.waiting} {capacity.waiting === 1 ? "pedido esperando" : "pedidos esperando"}, {capacity.free_partners} {capacity.free_partners === 1 ? "livre" : "livres"}</strong>
        ) : <strong>Entregadores dando conta</strong>}
        <div className="small-up">
          {capacity.online_partners} online
          {capacity.waiting_ready ? ` · ${capacity.waiting_ready} já pronto${capacity.waiting_ready === 1 ? "" : "s"} na loja` : ""}
          {short && waitMin >= 1 ? ` · o mais antigo espera há ${elapsedText(waitMin)}` : ""}
        </div>
        <div className="small-up">
          {capacity.active
            ? <>Movimento alto <strong>ligado</strong>{capacity.mode === "auto" ? " sozinho" : capacity.until ? ` até ${hm.format(new Date(capacity.until))}` : ""}: os clientes veem +{capacity.extra_minutes} min no prazo.</>
            : <>Movimento alto desligado{capacity.mode === "desligado" && capacity.until ? ` até ${hm.format(new Date(capacity.until))}` : ""}: prazo normal para os clientes.</>}
          {short ? " Chame mais entregadores pelo grupo ou ligue o bônus por 1 hora aqui embaixo." : ""}
        </div>
        {error ? <div className="error-text small-up">{error}</div> : null}
      </div>
      )}
      <div className="row-left wrap">
        {capacity.active
          ? <button className="btn sm" disabled={busy} onClick={() => void set("desligado")}>Desligar por 2 h</button>
          : <button className="btn sm primary" disabled={busy} onClick={() => void set("ligado")}>Ligar movimento alto</button>}
        {capacity.active ? (
          <select className="input sm" disabled={busy} aria-label="Minutos a mais para o cliente" value={capacity.extra_minutes}
            onChange={(e) => void set("ligado", Number(e.target.value))}>
            {[5, 10, 15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>+{m} min</option>)}
          </select>
        ) : null}
        {capacity.mode !== "auto" ? <button className="btn sm" disabled={busy} onClick={() => void set("auto")}>Voltar ao automático</button> : null}
      </div>
    </section>
  );
}
