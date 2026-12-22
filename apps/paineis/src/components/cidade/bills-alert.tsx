"use client";

// Aviso no topo de todas as telas do painel da cidade quando há conta vencida ou vencendo (só o franqueado vê).
import { billAlertText } from "@app/shared";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Alert = { overdue: number; today: number; next7: number };

export function BillsAlert({ cityId }: { cityId: string }) {
  const path = usePathname();
  const [alert, setAlert] = useState<Alert | null>(null);
  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_bills_alert", { city: cityId }).then(({ data }) => { if (active) setAlert((data as Alert | null) ?? null); });
    return () => { active = false; };
  }, [cityId, path]);
  const text = billAlertText(alert);
  if (!text || path === "/cidade/contas") return null;
  return (
    <div className="bills-alert no-print" role="status">
      <span>Contas a pagar: {text}.</span>
      <Link href="/cidade/contas" className="btn sm">Ver contas</Link>
    </div>
  );
}
