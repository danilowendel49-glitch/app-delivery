"use client";

import { Loading } from "@/components/ui";
import Link from "next/link";
import { STORE_SCREENS, closedUntilText, isStoreOwner, storeScreensFor, storeStateLabel, type StoreScreen } from "@app/shared";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { PanelShell } from "@/components/panel-shell";
import { StoreContext, outsideHoursText, type StoreInfo } from "@/components/loja/store-context";
import { StoreNotices } from "@/components/loja/store-notices";
import { endStoreVisit, getSupabase, inCityVisit, inStoreVisit, loginPath, storeVisitFrom } from "@/lib/supabase";
import { useAccess } from "@/lib/use-access";

// "screen" é a tela que o dono libera para o funcionário; Equipe é só do dono e Suporte é de todos.
const NAV: { href: string; label: string; group: string; screen?: StoreScreen; owner?: boolean }[] = [
  { href: "/loja", label: "Pedidos", group: "Operação", screen: "pedidos" },
  { href: "/loja/cardapio", label: "Cardápio", group: "Operação", screen: "cardapio" },
  { href: "/loja/cozinha", label: "Modo cozinha", group: "Operação", screen: "pedidos" },
  { href: "/loja/numeros", label: "Dashboard", group: "Vendas", screen: "numeros" },
  { href: "/loja/avaliacoes", label: "Avaliações", group: "Vendas", screen: "avaliacoes" },
  { href: "/loja/cupons", label: "Cupons", group: "Vendas", screen: "cupons" },
  { href: "/loja/repasses", label: "Repasses", group: "Dinheiro", screen: "repasses" },
  { href: "/loja/dados", label: "Horários e loja", group: "Loja", screen: "dados" },
  { href: "/loja/impressoras", label: "Impressoras", group: "Loja", screen: "dados" },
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

  // Visita da central: quem é da cidade abriu o painel desta loja em "Lojas e entregadores"
  const [visit, setVisit] = useState<{ store: StoreInfo; expires_at: string } | null | undefined>(undefined);
  useEffect(() => {
    if (access.loading || !access.session) return;
    let active = true;
    getSupabase().rpc("my_store_visit").then(({ data }) => {
      if (!active) return;
      const v = (data as unknown as { store: StoreInfo; expires_at: string } | null) ?? null;
      // A visita acabou (2 horas) ou foi encerrada: esta aba volta ao login da própria loja
      if (!v && inStoreVisit()) { endStoreVisit(); window.location.reload(); return; }
      setVisit(v);
    });
    return () => { active = false; };
  }, [access.loading, access.session]);
  const leaveVisit = async () => {
    await getSupabase().rpc("city_leave_store");
    // Volta para a lista de lojas de onde a pessoa veio: a da cidade ou a da rede
    const back = storeVisitFrom() === "rede" && !inCityVisit() ? "/rede?tela=lojas" : "/cidade/pessoas";
    endStoreVisit();
    window.location.assign(back);
  };

  const storeIds = access.roles.filter((r) => r.role === "loja_dono" || r.role === "loja_funcionario").map((r) => r.store_id!);
  const key = storeIds.join();
  useEffect(() => {
    if (access.loading || !access.session || visit !== null || storeIds.length === 0) return;
    getSupabase().from("stores").select("id, name, is_open, paused_until, logo_url, city_id, kanban_hidden, prep_minutes, busy_extra_minutes, busy_until, store_hours(weekday, opens_at, closes_at)").in("id", storeIds).order("name")
      .then(({ data }) => {
        setStores(data ?? []);
        const saved = typeof window !== "undefined" ? localStorage.getItem("loja-atual") : null;
        setStoreId((current) => current ?? (data ?? []).find((s) => s.id === saved)?.id ?? data?.[0]?.id ?? null);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access.loading, access.session, key, version, visit]);

  const reviewStoreId = visit ? visit.store.id : storeId;
  useEffect(() => {
    if (!reviewStoreId) return;
    let active = true;
    getSupabase().from("reviews").select("id", { count: "exact", head: true })
      .eq("store_id", reviewStoreId).lte("store_rating", 2).is("store_reply", null)
      .then(({ count }) => { if (active) setLowReviews(count ?? 0); });
    return () => { active = false; };
  }, [reviewStoreId, pathname]);

  // Situação pela conta do servidor (horário do app na cidade e "fechada pela central"), a cada minuto
  const [openInfo, setOpenInfo] = useState<{ store: string; state: string; city_closed_until: string | null; city_closed_reason: string | null } | null>(null);
  useEffect(() => {
    if (!reviewStoreId) return;
    let active = true;
    const load = () => getSupabase().rpc("store_hours_info", { store: reviewStoreId }).then(({ data }) => {
      if (active && data) setOpenInfo({ store: reviewStoreId, ...(data as { state: string; city_closed_until: string | null; city_closed_reason: string | null }) });
    });
    void load();
    const t = setInterval(load, 60_000);
    return () => { active = false; clearInterval(t); };
  }, [reviewStoreId, version, pathname]);

  const noStores = !access.loading && access.session && visit === null && storeIds.length === 0;
  // Em visita, a única loja do painel é a visitada
  const shown = visit ? [visit.store] : stores;
  const shownId = visit ? visit.store.id : storeId;
  if (!noStores && (access.loading || !access.session || !shown)) return <main className="page"><Loading kind="page" /></main>;
  const store = shown?.find((s) => s.id === shownId);
  if (!store || !shown) {
    return (
      <main className="page">
        <Link href="/" className="muted">← Áreas</Link>
        <h1 className="brand">Painel da loja</h1>
        <p className="error">Você não tem acesso a nenhuma loja.</p>
      </main>
    );
  }

  const visiting = visit?.store.id === store.id;
  const owner = !visiting && isStoreOwner(access.roles, store.id);
  const screens: StoreScreen[] = visiting ? STORE_SCREENS.map(([k]) => k) : storeScreensFor(access.roles, store.id);
  const nav = NAV.filter((n) => (n.owner ? owner : !n.screen || screens.includes(n.screen)));
  const here = [...NAV].sort((x, y) => y.href.length - x.href.length).find((n) => pathname === n.href || pathname.startsWith(`${n.href}/`));
  const blocked = here ? !nav.includes(here) : false;

  const paused = store.paused_until ? new Date(store.paused_until) > new Date() : false;
  // Botão ligado mas fora do horário: o cliente vê a loja fechada; o painel precisa dizer o mesmo
  const outside = outsideHoursText(store);
  // A conta do servidor vale mais (horário do app na cidade, datas especiais, central)
  const live = openInfo && openInfo.store === store.id ? openInfo : null;
  const statusText = live && live.state !== "aberta" && live.state !== "botao_desligado" && live.state !== "pausada"
    ? (live.state === "fora_do_horario" && outside ? `Fora do horário · ${outside}` : storeStateLabel(live.state))
    : store.is_open ? (paused ? "Pausada" : outside ? `Fora do horário · ${outside}` : "Aberta") : "Fechada";
  const statusOk = live ? live.state === "aberta" : store.is_open && !paused && !outside;

  const choose = (id: string) => {
    localStorage.setItem("loja-atual", id);
    setStoreId(id);
  };

  return (
    <StoreContext.Provider value={{ store, stores: shown, setStoreId: choose, refreshStores: () => setVersion((v) => v + 1), cityClosed: Boolean(live?.city_closed_until) || live?.state === "cidade_fechada" }}>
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
              {shown.length > 1 ? (
                <select value={store.id} onChange={(e) => choose(e.target.value)} aria-label="Loja">
                  {shown.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              ) : <strong>{store.name}</strong>}
              <div className={statusOk ? "ok-text" : "muted small-up"}><span className="dot-inline" aria-hidden /> {statusText}</div>
            </div>
          </div>
          </>
        }
      >
        {visiting ? (
          <div className="visit-bar" role="status">
            <span>Você está no painel da loja <strong>{store.name}</strong> como {storeVisitFrom() === "rede" ? "rede" : "central"}. O que fizer aqui fica registrado com o seu nome.</span>
            <button className="btn sm" onClick={leaveVisit}>Sair da loja</button>
          </div>
        ) : null}
        {live?.city_closed_until ? (
          <div className="visit-bar bad" role="alert">
            <span><strong>A central fechou a loja {closedUntilText(live.city_closed_until)}.</strong>{live.city_closed_reason ? ` Motivo: ${live.city_closed_reason}.` : ""} O cliente não vê a loja aberta. Para reabrir antes, fale com a central.</span>
          </div>
        ) : live?.state === "cidade_fechada" ? (
          <div className="visit-bar" role="status">
            <span>O app está fechado na cidade agora. Os pedidos voltam quando ele abrir.{outside ? ` Sua loja: ${outside}.` : ""}</span>
          </div>
        ) : null}
        {blocked ? (
          <section className="card stack">
            <h1 className="h1">Tela não liberada</h1>
            <p className="muted">O dono da loja não liberou esta tela para você. Peça a ele para liberar em Equipe.</p>
            {nav[0] ? <Link className="btn primary sm" href={nav[0].href}>Ir para {nav[0].label}</Link> : null}
          </section>
        ) : children}
        {visiting ? null : <StoreNotices storeId={store.id} />}
      </PanelShell>
    </StoreContext.Provider>
  );
}
