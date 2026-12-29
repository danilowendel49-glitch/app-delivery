"use client";

import { Loading } from "@/components/ui";
import Link from "next/link";
import { cityPathAllowed } from "@app/shared";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { PanelShell } from "@/components/panel-shell";
import { BillsAlert } from "@/components/cidade/bills-alert";
import { NetworkStatus } from "@/components/cidade/network-status";
import { CityContext, type CityInfo } from "@/components/cidade/city-context";
import { TwoFactorGate } from "@/components/two-factor";
import { endCityVisit, getSupabase, inCityVisit, loginPath } from "@/lib/supabase";
import { useAccess } from "@/lib/use-access";

const NAV = [
  { href: "/cidade", label: "Central", group: "Operação" },
  { href: "/cidade/monitoramento", label: "Monitoramento", group: "Operação" },
  { href: "/cidade/pedidos", label: "Pedidos", group: "Operação" },
  { href: "/cidade/horarios", label: "Horários e abertura", group: "Operação" },
  { href: "/cidade/mapa", label: "Mapa", group: "Operação" },
  { href: "/cidade/saude", label: "Saúde", group: "Operação" },
  { href: "/cidade/encomendas", label: "Encomendas e mototáxi", group: "Operação" },
  { href: "/cidade/dashboard", label: "Dashboard", group: "Números" },
  { href: "/cidade/relatorios", label: "Relatórios", group: "Números" },
  { href: "/cidade/pessoas", label: "Cadastros e aprovações", group: "Pessoas" },
  { href: "/cidade/lojas", label: "Lojas no app", group: "Pessoas" },
  { href: "/cidade/segmentos", label: "Segmentos do app", group: "Pessoas" },
  { href: "/cidade/avisos", label: "Avisos", group: "Pessoas" },
  { href: "/cidade/clientes", label: "Clientes", group: "Pessoas" },
  { href: "/cidade/avaliacoes", label: "Avaliações", group: "Pessoas" },
  { href: "/cidade/suporte", label: "Suporte", group: "Pessoas" },
  { href: "/cidade/caixa", label: "Caixa", group: "Dinheiro" },
  { href: "/cidade/repasses", label: "Repasses", group: "Dinheiro" },
  { href: "/cidade/notas", label: "Notas", group: "Dinheiro" },
  { href: "/cidade/contas", label: "Contas a pagar", group: "Dinheiro" },
  { href: "/cidade/pagamentos", label: "Pagamentos", group: "Dinheiro" },
  { href: "/cidade/marketing", label: "Cupons e avisos", group: "Marketing" },
  { href: "/cidade/premios", label: "Roleta e sorteios", group: "Marketing" },
  { href: "/cidade/fidelidade", label: "Extrato da fidelidade", group: "Marketing" },
  { href: "/cidade/pico", label: "Horários de pico", group: "Configurações" },
  { href: "/cidade/taxas", label: "Taxas e regras", group: "Configurações" },
  { href: "/cidade/seguranca", label: "Segurança", group: "Configurações" },
  { href: "/cidade/equipe", label: "Equipe", group: "Configurações" },
];

export default function CityLayout({ children }: { children: ReactNode }) {
  const access = useAccess();
  const router = useRouter();
  const pathname = usePathname();
  const [cities, setCities] = useState<CityInfo[] | null>(null);
  const [cityId, setCityId] = useState<string | null>(null);

  useEffect(() => {
    if (!access.loading && !access.session) router.replace(loginPath());
  }, [access.loading, access.session, router]);

  const network = access.roles.some((r) => r.role === "rede_admin");
  const staffCities = access.roles.filter((r) => r.role === "cidade_admin" || r.role === "cidade_operador").map((r) => r.city_id!);
  const key = `${network}:${staffCities.join()}`;
  useEffect(() => {
    if (access.loading || !access.session || (!network && staffCities.length === 0)) return;
    let q = getSupabase().from("cities").select("id, name, state").order("name");
    if (!network) q = q.in("id", staffCities);
    q.then(({ data }) => {
      setCities(data ?? []);
      const saved = typeof window !== "undefined" ? localStorage.getItem("cidade-atual") : null;
      setCityId((cur) => cur ?? (data ?? []).find((c) => c.id === saved)?.id ?? data?.[0]?.id ?? null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access.loading, access.session, key]);

  const noAccess = !access.loading && access.session && !network && staffCities.length === 0;
  if (!noAccess && (access.loading || !access.session || !cities)) return <main className="page"><Loading kind="page" /></main>;
  const city = cities?.find((c) => c.id === cityId);
  if (noAccess || !city || !cities) {
    return (
      <main className="page">
        <Link href="/" className="muted">← Áreas</Link>
        <h1 className="brand">Painel da cidade</h1>
        <p className="error">Você não tem acesso a esta área.</p>
      </main>
    );
  }

  const isAdmin = network || access.roles.some((r) => r.role === "cidade_admin" && r.city_id === city.id);
  // Subgerente: só as telas que o franqueado liberou (o banco confere de novo nas telas de dinheiro e números)
  const myScreens = isAdmin ? [] : (access.roles.find((r) => r.role === "cidade_operador" && r.city_id === city.id)?.permissions ?? []);
  // Equipe e Contas a pagar são só do franqueado
  const adminOnly = (path: string) => path.startsWith("/cidade/equipe") || path.startsWith("/cidade/contas");
  const nav = NAV.filter((n) => (adminOnly(n.href) ? isAdmin : cityPathAllowed(myScreens, n.href)))
    // As Ferramentas do pico são uma aba do Monitoramento: o item do menu fica aceso nas duas
    .map((n) => (n.href === "/cidade/monitoramento" && pathname.startsWith("/cidade/monitoramento/") ? { ...n, active: true } : n));
  const blocked = !cityPathAllowed(myScreens, pathname) || (adminOnly(pathname) && !isAdmin);
  const choose = (id: string) => { localStorage.setItem("cidade-atual", id); setCityId(id); };
  const other = cities.find((c) => c.id !== city.id);

  return (
    <TwoFactorGate area="Painel da cidade" onSignOut={() => getSupabase().auth.signOut()}>
    <CityContext.Provider value={{ city, cities, isAdmin, setCityId: choose }}>
      <PanelShell
        area="Painel da cidade"
        nav={nav}
        userName={access.name ? `${access.name}${isAdmin ? "" : myScreens.length ? " · subgerente" : " · operador"}` : null}
        onSignOut={() => getSupabase().auth.signOut()}
        context={
          <div className="context-chip">
            {cities.length > 2 ? null : <strong>{city.name} · {city.state}</strong>}
            {network && inCityVisit() ? <button className="linkbtn small" onClick={() => { endCityVisit(); window.location.assign("/rede?tela=cidades"); }}>voltar para a rede</button> : null}
            {cities.length > 2 ? (
              <select className="input sm" value={city.id} onChange={(e) => choose(e.target.value)} aria-label="Trocar de cidade">
                {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            ) : other ? <button className="linkbtn small" onClick={() => choose(other.id)}>trocar para {other.name}</button> : null}
          </div>
        }
      >
        <NetworkStatus cityId={city.id} />
        {isAdmin ? <BillsAlert cityId={city.id} /> : null}
        {blocked ? (
          <>
            <h1 className="h1">Tela não liberada</h1>
            <p className="muted">Esta tela não está liberada para você. Fale com o franqueado da cidade.</p>
          </>
        ) : children}
      </PanelShell>
    </CityContext.Provider>
    </TwoFactorGate>
  );
}
