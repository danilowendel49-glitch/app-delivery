"use client";
// Plantão da Central (29/12): quem está cuidando de quê agora. Cada pessoa da equipe entra e sai do próprio
// plantão; o posto (Tudo, Comida, Encomendas ou Mototáxi) é escolhido pelo franqueado na Equipe. Ao entrar,
// a fila já abre na aba do seu posto. Serviço ligado sem ninguém no plantão aparece em vermelho.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { DESK_POST_LABEL, dutyLine, type DeskPost, type DutyData } from "@app/shared";
import { getSupabase } from "@/lib/supabase";

export function DutyStrip({ cityId, now, onMyPost }: { cityId: string; now: number; onMyPost: (post: DeskPost) => void }) {
  const [data, setData] = useState<DutyData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data: d, error: err } = await getSupabase().rpc("city_desk", { city: cityId });
    if (!err && d) setData(d as unknown as DutyData);
  }, [cityId]);
  // confere a cada minuto (quem entrou e saiu)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga do plantão e conferência a cada minuto
    void load(); const t = setInterval(() => void load(), 60_000); return () => clearInterval(t); }, [load]);

  if (!data || data.people.length === 0) return null;
  const me = data.people.find((p) => p.me);
  const line = dutyLine(data, now);
  const toggle = async () => {
    if (!me || busy) return;
    setBusy(true); setError(null);
    const { data: d, error: err } = await getSupabase().rpc("city_desk_duty", { city: cityId, on_duty: !me.on_duty });
    setBusy(false);
    if (err) { setError(err.message); return; }
    const next = d as unknown as DutyData;
    setData(next);
    const mine = next.people.find((p) => p.me);
    if (mine?.on_duty) onMyPost(mine.post);
  };
  return (
    <div className={`cx-duty${line.uncovered.length ? " bad" : ""}`} role="status">
      <span className="cx-duty-title">Plantão</span>
      <span className="cx-duty-who">{line.text}</span>
      {line.uncovered.length ? <span className="cx-duty-gap">{line.uncovered.join(" e ")} sem ninguém</span> : null}
      <span className="cx-duty-grow" />
      {error ? <span className="error-text">{error}</span> : null}
      {data.can_assign ? <Link className="mn-link" href="/cidade/equipe">Escolher os postos</Link> : null}
      {me ? (
        <button type="button" className={`btn sm${me.on_duty ? "" : " primary"}`} disabled={busy} onClick={() => void toggle()}
          title={me.on_duty ? undefined : `Seu posto: ${DESK_POST_LABEL[me.post]}. A fila abre na aba dele.`}>
          {me.on_duty ? "Sair do plantão" : "Entrar no plantão"}
        </button>
      ) : null}
    </div>
  );
}
