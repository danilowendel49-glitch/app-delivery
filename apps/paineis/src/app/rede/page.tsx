"use client";

import { Loading } from "@/components/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PanelShell, type NavItem } from "@/components/panel-shell";
import { NetworkPage, TABS, type Tab } from "@/components/rede/network-page";
import { getSupabase, loginPath } from "@/lib/supabase";
import { TwoFactorGate } from "@/components/two-factor";
import { useAccess } from "@/lib/use-access";

// Grupos do menu da rede (mesma moldura dos painéis da loja e da cidade)
const GROUP: Record<Tab, string> = {
  geral: "Rede", ranking: "Rede", cidades: "Rede", alertas: "Rede", lojas: "Pessoas", entregadores: "Pessoas", clientes: "Pessoas", suporte: "Pessoas",
  financeiro: "Dinheiro", marketing: "Crescimento", qualidade: "Crescimento", pronto: "Configurações", config: "Configurações",
};
const ORDER: Tab[] = ["geral", "ranking", "cidades", "alertas", "lojas", "entregadores", "clientes", "suporte", "financeiro", "marketing", "qualidade", "pronto", "config"];

export default function Page() {
  const access = useAccess();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("geral");
  const [alerts, setAlerts] = useState(0);

  useEffect(() => {
    if (!access.loading && !access.session) router.replace(loginPath());
  }, [access.loading, access.session, router]);

  if (access.loading || !access.session) return <main className="page"><Loading kind="page" /></main>;
  if (!access.roles.some((r) => r.role === "rede_admin")) {
    return (
      <main className="page">
        <Link href="/" className="muted">← Áreas</Link>
        <h1 className="brand">Painel da rede</h1>
        <p className="error">Você não tem acesso a esta área.</p>
      </main>
    );
  }

  const label = (k: Tab) => TABS.find(([key]) => key === k)?.[1] ?? k;
  const nav: NavItem[] = ORDER.map((k) => ({
    href: "/rede", label: label(k), group: GROUP[k], active: tab === k, badge: k === "alertas" ? alerts : undefined,
    onSelect: () => { setTab(k); window.scrollTo({ top: 0 }); },
  }));

  return (
    <TwoFactorGate area="Painel da rede" onSignOut={() => getSupabase().auth.signOut()}>
    <PanelShell area="Painel da rede" nav={nav} userName={access.name} onSignOut={() => getSupabase().auth.signOut()}
      context={<div className="context-chip"><strong>Todas as cidades</strong></div>}>
      <NetworkPage tab={tab} onAlerts={setAlerts} />
    </PanelShell>
    </TwoFactorGate>
  );
}
