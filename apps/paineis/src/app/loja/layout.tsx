"use client";

import Link from "next/link";
import { isStoreOwner, storeScreensFor, type StoreScreen } from "@app/shared";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { PanelShell } from "@/components/panel-shell";
import { StoreContext, type StoreInfo } from "@/components/loja/store-context";
import { StoreNotices } from "@/components/loja/store-notices";
import { getSupabase, loginPath } from "@/lib/supabase";
import { useAccess } from "@/lib/use-access";

// "screen" é a tela que o dono libera para o funcionário; Equipe é só do dono e Suporte é de todos.
const NAV: { href: string; label: string; group: string; screen?: StoreScreen; owner?: boolean }[] = [
  { href: "/loja", label: "Pedidos", group: "Operação", screen: "pedidos" },
  { href: "/loja/cardapio", label: "Cardápio", group: "Operação", screen: "cardapio" },
  { href: "/loja/numeros", label: "Dashboard", group: "Vendas", screen: "numeros" },
  { href: "/loja/avaliacoes", label: "Avaliações", group: "Vendas", screen: "avaliacoes" },
  { href: "/loja/cupons", label: "Cupons", group: "Vendas", screen: "cupons" },
  { href: "/loja/repasses", label: "Repasses", group: "Dinheiro", screen: "repasses" },
  { href: "/loja/dados", label: "Horários e loja", group: "Loja", screen: "dados" },
  { href: "/loja/equipe", label: "Equipe", group: "Loja", owner: true },
  { href: "/loja/suporte", label: "Suporte", group: "Loja" },
];

export default function StoreLayout({ children }: { children: ReactNode }) {
  const access = useAccess();
  const router = useRouter();
  const pathname = usePathname();
  const [stores, setStores] = useState<StoreInfo[] | null>(null);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  // Alerta de nota baixa: quantas avaliações de 1 ou 2 estrelas a loja ainda não respondeu
  const [lowReviews, setLowReviews] = useState(0);

  useEffect(() => {
    if (!access.loading && !access.session) router.replace(loginPath());
  }, [access.loading, access.session, router]);

  const storeIds = access.roles.filter((r) => r.role === "loja_dono" || r.role === "loja_funcionario").map((r) => r.store_id!);
  const key = storeIds.join();
  useEffect(() => {
    if (access.loading || !access.session || storeIds.length === 0) return;
    getSupabase().from("stores").select("id, name, is_open, paused_until, logo_url, city_id, kanban_hidden").in("id", storeIds).order("name")
      .then(({ data }) => {
        setStores(data ?? []);
        const saved = typeof window !== "undefined" ? localStorage.getItem("loja-atual") : null;
        setStoreId((current) => current ?? (data ?? []).find((s) => s.id === saved)?.id ?? data?.[0]?.id ?? null);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access.loading, access.session, key, version]);

  useEffect(() => {
    if (!storeId) return;
    let active = true;
    getSupabase().from("reviews").select("id", { count: "exact", head: true })
      .eq("store_id", storeId).lte("store_rating", 2).is("store_reply", null)
      .then(({ count }) => { if (active) setLowReviews(count ?? 0); });
    return () => { active = false; };
  }, [storeId, pathname]);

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

  const owner = isStoreOwner(access.roles, store.id);
  const screens = storeScreensFor(access.roles, store.id);
  const nav = NAV.filter((n) => (n.owner ? owner : !n.screen || screens.includes(n.screen)));
  const here = [...NAV].sort((x, y) => y.href.length - x.href.length).find((n) => pathname === n.href || pathname.startsWith(`${n.href}/`));
  const blocked = here ? !nav.includes(here) : false;

  const paused = store.paused_until ? new Date(store.paused_until) > new Date() : false;

  const choose = (id: string) => {
    localStorage.setItem("loja-atual", id);
    setStoreId(id);
  };

  return (
    <StoreContext.Provider value={{ store, stores, setStoreId: choose, refreshStores: () => setVersion((v) => v + 1) }}>
      <PanelShell
        area="Painel da loja"
        nav={nav.map(({ href, label, group }) => ({ href, label, group, badge: href === "/loja/avaliacoes" ? lowReviews : undefined }))}
        userName={access.name}
        onSignOut={() => getSupabase().auth.signOut()}
        context={
          <>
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
          </>
        }
      >
        {blocked ? (
          <section className="card stack">
            <h1 className="h1">Tela não liberada</h1>
            <p className="muted">O dono da loja não liberou esta tela para você. Peça a ele para liberar em Equipe.</p>
            {nav[0] ? <Link className="btn primary sm" href={nav[0].href}>Ir para {nav[0].label}</Link> : null}
          </section>
        ) : children}
        <StoreNotices storeId={store.id} />
      </PanelShell>
    </StoreContext.Provider>
  );
}
