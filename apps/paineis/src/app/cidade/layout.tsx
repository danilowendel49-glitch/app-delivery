"use client";

import { BRAND_NAME } from "@app/shared";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { CityContext, type CityInfo } from "@/components/cidade/city-context";
import { getSupabase, loginPath } from "@/lib/supabase";
import { useAccess } from "@/lib/use-access";

const NAV = [
  { group: "Operação", items: [
    { href: "/cidade", label: "Central de pedidos" },
    { href: "/cidade/pedidos", label: "Todos os pedidos" },
    { href: "/cidade/pessoas", label: "Lojas e entregadores" },
  ] },
  { group: "Negócio", items: [
    { href: "/cidade/dashboard", label: "Dashboard" },
    { href: "/cidade/repasses", label: "Repasses de segunda" },
    { href: null, label: "Clientes" },
    { href: "/cidade/marketing", label: "Cupons e avisos" },
    { href: null, label: "Taxas e regras" },
  ] },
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
      <div className="shell">
        <aside className="sidebar">
          <div className="sidebar-brand"><span className="logo-dot" />Painel da cidade</div>
          <div className="store-card">
            <div>
              <strong>{city.name} · {city.state}</strong>
              {other ? <div><button className="linkbtn small" onClick={() => choose(other.id)}>trocar para {other.name}</button></div> : null}
            </div>
          </div>
          {NAV.map((g) => (
            <div key={g.group}>
              <div className="nav-group">{g.group}</div>
              {g.items.map((i) =>
                i.href ? (
                  <Link key={i.label} href={i.href} className={`nav-item${pathname === i.href ? " active" : ""}`}>{i.label}</Link>
                ) : (
                  <span key={i.label} className="nav-item soon" title="Em uma próxima etapa">{i.label}</span>
                ),
              )}
            </div>
          ))}
          <div className="autopilot">
            <strong>Piloto automático ligado</strong>
            <span>Despacho, avisos e fechamento de segunda rodam sozinhos. Você só é chamado quando algo sai do normal.</span>
          </div>
          <div className="sidebar-foot">
            <span className="muted">{access.name}{isAdmin ? "" : " · operador"}</span>
            <button className="linkbtn" onClick={() => getSupabase().auth.signOut()}>Sair</button>
            <span className="muted small">{BRAND_NAME}</span>
          </div>
        </aside>
        <main className="content">{children}</main>
      </div>
    </CityContext.Provider>
  );
}
