"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { PanelShell } from "@/components/panel-shell";
import { StoreContext, type StoreInfo } from "@/components/loja/store-context";
import { getSupabase, loginPath } from "@/lib/supabase";
import { useAccess } from "@/lib/use-access";

const NAV = [
  { href: "/loja", label: "Pedidos" },
  { href: "/loja/cardapio", label: "Cardápio" },
  { href: "/loja/numeros", label: "Dashboard" },
  { href: "/loja/cupons", label: "Cupons" },
  { href: "/loja/avaliacoes", label: "Avaliações" },
  { href: "/loja/repasses", label: "Repasses" },
  { href: "/loja/dados", label: "Horários e loja" },
  { href: "/loja/equipe", label: "Equipe" },
  { href: "/loja/suporte", label: "Suporte" },
];

export default function StoreLayout({ children }: { children: ReactNode }) {
  const access = useAccess();
  const router = useRouter();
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
      <PanelShell
        area="Painel da loja"
        nav={NAV}
        userName={access.name}
        onSignOut={() => getSupabase().auth.signOut()}
        context={
          <div className="context-chip">
            <div className="store-logo">{store.logo_url ? <img src={store.logo_url} alt="" /> : "Logo"}</div>
            <div>
              {stores.length > 1 ? (
                <select value={store.id} onChange={(e) => choose(e.target.value)} aria-label="Loja">
                  {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              ) : <strong>{store.name}</strong>}
              <div className={store.is_open && !paused ? "ok-text" : "muted small-up"}>● {store.is_open ? (paused ? "Pausada" : "Aberta") : "Fechada"}</div>
            </div>
          </div>
        }
      >
        {children}
      </PanelShell>
    </StoreContext.Provider>
  );
}
