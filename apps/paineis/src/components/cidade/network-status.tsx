"use client";

// Faixa no topo do painel da cidade: gestão travada pela rede, royalties vencendo ou vencidos,
// e o que a rede não liberou para esta cidade.
import { formatBRL } from "@app/shared";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Status = {
  blocked: boolean; blocked_reason: "royalties" | "manual" | null; blocked_note: string | null; grace_days: number;
  can: Record<"lojas" | "cupons" | "campanhas" | "banners" | "equipe" | "comissao", boolean>;
  royalties: { id: string; month: string; amount_cents: number; due_date: string; overdue: boolean }[]; today: string;
};
const LABEL: Record<string, string> = { lojas: "cadastrar loja", cupons: "cupom da operação", campanhas: "campanhas", banners: "banners", equipe: "equipe nova" };
const dayBr = (iso: string) => iso.split("-").reverse().join("/");
const monthBr = (ym: string) => ym.split("-").reverse().join("/");

export function NetworkStatus({ cityId }: { cityId: string }) {
  const path = usePathname();
  const [s, setS] = useState<Status | null>(null);
  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_network_status", { city: cityId }).then(({ data }) => { if (active) setS((data as unknown as Status | null) ?? null); });
    return () => { active = false; };
  }, [cityId, path]);
  if (!s) return null;
  const open = s.royalties;
  const total = open.reduce((t, r) => t + r.amount_cents, 0);
  const soon = open.filter((r) => !r.overdue && (new Date(`${r.due_date}T12:00:00`).getTime() - new Date(`${s.today}T12:00:00`).getTime()) / 86_400_000 <= 3);
  const off = Object.entries(s.can).filter(([k, v]) => !v && LABEL[k]).map(([k]) => LABEL[k]);

  if (s.blocked) {
    return (
      <div className="bills-alert no-print" role="alert" style={{ background: "#FEE2E2", color: "#7F1D1D" }}>
        <span>
          <strong>Gestão da cidade travada pela rede.</strong>{" "}
          {s.blocked_reason === "royalties" ? `Royalties em atraso${total ? `: ${formatBRL(total)}` : ""}.` : s.blocked_note ? `${s.blocked_note}.` : ""}{" "}
          Os pedidos seguem normais, mas cadastro de loja, cupons, campanhas, banners, equipe e comissão ficam parados até a rede liberar.
          {s.blocked_reason === "royalties" ? " Pagou? Avise a rede para dar baixa." : ""}
        </span>
      </div>
    );
  }
  if (open.some((r) => r.overdue) || soon.length) {
    const late = open.filter((r) => r.overdue);
    const r = late[0] ?? soon[0]!;
    return (
      <div className="bills-alert no-print" role="status">
        <span>
          Royalties de {monthBr(r.month)}: {formatBRL(r.amount_cents)}, {r.overdue ? `venceram em ${dayBr(r.due_date)}` : r.due_date === s.today ? "vencem hoje" : `vencem em ${dayBr(r.due_date)}`}.
          {" "}Sem o pagamento, a gestão da cidade trava {s.grace_days ? `${s.grace_days} ${s.grace_days === 1 ? "dia" : "dias"} depois do vencimento` : "no dia seguinte ao vencimento"} (os pedidos seguem normais).
        </span>
      </div>
    );
  }
  if (off.length && (path.startsWith("/cidade/lojas") || path.startsWith("/cidade/marketing") || path.startsWith("/cidade/equipe"))) {
    return <div className="bills-alert no-print" role="status"><span>A rede não liberou nesta cidade: {off.join(", ")}.</span></div>;
  }
  return null;
}
