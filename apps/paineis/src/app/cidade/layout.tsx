"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { PanelShell } from "@/components/panel-shell";
import { CityContext, type CityInfo } from "@/components/cidade/city-context";
import { getSupabase, loginPath } from "@/lib/supabase";
import { useAccess } from "@/lib/use-access";

const NAV = [
  { href: "/cidade", label: "Central" },
  { href: "/cidade/pedidos", label: "Pedidos" },
  { href: "/cidade/mapa", label: "Mapa" },
  { href: "/cidade/dashboard", label: "Dashboard" },
  { href: "/cidade/relatorios", label: "Relatórios" },
  { href: "/cidade/pessoas", label: "Lojas e entregadores" },
  { href: "/cidade/pico", label: "Horários de pico" },
  { href: "/cidade/saude", label: "Saúde da operação" },
  { href: "/cidade/clientes", label: "Clientes" },
  { href: "/cidade/caixa", label: "Caixa" },
  { href: "/cidade/repasses", label: "Repasses" },
  { href: "/cidade/notas", label: "Notas" },
  { href: "/cidade/marketing", label: "Cupons e avisos" },
  { href: "/cidade/premios", label: "Roleta e sorteios" },
  { href: "/cidade/avaliacoes", label: "Avaliações" },
  { href: "/cidade/suporte", label: "Suporte" },
  { href: "/cidade/taxas", label: "Taxas e regras" },
];

export default function CityLayout({ children }: { children: ReactNode }) {
  const access = useAccess();
  const router = useRouter();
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
  if (!noAccess && (access.loading || !access.session || !cities)) return <main className="page"><p className="muted">Carregando…</p></main>;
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
  const choose = (id: string) => { localStorage.setItem("cidade-atual", id); setCityId(id); };
  const other = cities.find((c) => c.id !== city.id);

  return (
    <CityContext.Provider value={{ city, cities, isAdmin, setCityId: choose }}>
      <PanelShell
        area="Painel da cidade"
        nav={NAV}
        userName={access.name ? `${access.name}${isAdmin ? "" : " · operador"}` : null}
        onSignOut={() => getSupabase().auth.signOut()}
        context={
          <div className="context-chip">
            <strong>{city.name} · {city.state}</strong>
            {other ? <button className="linkbtn small" onClick={() => choose(other.id)}>trocar para {other.name}</button> : null}
          </div>
        }
      >
        {children}
      </PanelShell>
    </CityContext.Provider>
  );
}
