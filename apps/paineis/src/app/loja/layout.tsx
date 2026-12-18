"use client";

import { BRAND_NAME } from "@app/shared";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { StoreContext, type StoreInfo } from "@/components/loja/store-context";
import { getSupabase, loginPath } from "@/lib/supabase";
import { useAccess } from "@/lib/use-access";

const NAV = [
  { group: "Operação", items: [
    { href: "/loja", label: "Pedidos" },
    { href: "/loja/cardapio", label: "Cardápio" },
    { href: null, label: "Horários e loja" },
  ] },
  { group: "Vendas", items: [{ href: null, label: "Promoções e cupons" }, { href: null, label: "Avaliações" }, { href: null, label: "Dashboard e desempenho" }] },
  { group: "Financeiro", items: [{ href: null, label: "Repasses" }, { href: null, label: "Equipe" }] },
];

export default function StoreLayout({ children }: { children: ReactNode }) {
  const access = useAccess();
  const router = useRouter();
  const pathname = usePathname();
  const [stores, setStores] = useState<StoreInfo[] | null>(null);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!access.loading && !access.session) router.replace(loginPath());
  }, [access.loading, access.session, router]);

  const storeIds = access.roles.filter((r) => r.role === "loja_dono" || r.role === "loja_funcionario").map((r) => r.store_id!);
  const key = storeIds.join();
  useEffect(() => {
    if (access.loading || !access.session || storeIds.length === 0) return;
    getSupabase().from("stores").select("id, name, is_open, paused_until, logo_url, city_id").in("id", storeIds).order("name")
      .then(({ data }) => {
        setStores(data ?? []);
        const saved = typeof window !== "undefined" ? localStorage.getItem("loja-atual") : null;
        setStoreId((current) => current ?? (data ?? []).find((s) => s.id === saved)?.id ?? data?.[0]?.id ?? null);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access.loading, access.session, key, version]);

  const noStores = !access.loading && access.session && storeIds.length === 0;
  if (!noStores && (access.loading || !access.session || !stores)) return <main className="page"><p className="muted">Carregando…</p></main>;
  const store = stores?.find((s) => s.id === storeId);
  if (!store || !stores) {
    return (
      <main className="page">
        <Link href="/" className="muted">← Áreas</Link>
        <h1 className="brand">Painel da loja</h1>
        <p className="error">Você não tem acesso a nenhuma loja.</p>
      </main>
    );
  }

  const paused = store.paused_until ? new Date(store.paused_until) > new Date() : false;

  const choose = (id: string) => {
    localStorage.setItem("loja-atual", id);
    setStoreId(id);
  };

  return (
    <StoreContext.Provider value={{ store, stores, setStoreId: choose, refreshStores: () => setVersion((v) => v + 1) }}>
      <div className="shell">
        <aside className="sidebar">
          <div className="sidebar-brand"><span className="logo-dot" />Painel do parceiro</div>
          <div className="store-card">
            <div className="store-logo">{store.logo_url ? <img src={store.logo_url} alt="" /> : "Logo"}</div>
            <div>
              {stores.length > 1 ? (
                <select value={store.id} onChange={(e) => choose(e.target.value)} aria-label="Loja">
                  {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              ) : <strong>{store.name}</strong>}
              <div className={store.is_open && !paused ? "ok-text" : "muted"}>● {store.is_open ? (paused ? "Pausada" : "Aberta") : "Fechada"}</div>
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
          <div className="sidebar-foot">
            <span className="muted">{access.name}</span>
            <button className="linkbtn" onClick={() => getSupabase().auth.signOut()}>Sair</button>
            <span className="muted small">{BRAND_NAME}</span>
          </div>
        </aside>
        <main className="content">{children}</main>
      </div>
    </StoreContext.Provider>
  );
}
