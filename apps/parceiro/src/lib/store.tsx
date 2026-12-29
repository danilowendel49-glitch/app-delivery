// Acesso de loja no app empresarial: quem tem cadastro de loja (dono ou funcionário) cai na área da loja;
// os outros seguem para a área do entregador. Ninguém é os dois: o app não pergunta, abre conforme o cadastro.
import { ORDER_ISSUES_SELECT, storeScreensFor, type ItemSnapshotExtras, type StoreHour, type StoreScreen, type OrderIssue, type OrderReconfirm, type OrderStatus, type OrderType, type PaymentMethod } from "@app/shared";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useSession } from "./session";
import { supabase } from "./supabase";

export type StoreInfo = {
  id: string; name: string; city_id: string; is_open: boolean; paused_until: string | null; prep_minutes: number;
  busy_extra_minutes: number; busy_until: string | null;
  /** Horários cadastrados: com o botão ligado mas fora do horário, o cliente vê a loja fechada */
  store_hours?: StoreHour[];
  /** A loja aceita pedido agendado (a própria loja liga e desliga) */
  accepts_scheduled: boolean;
  /** O dono liberou a tela de Pedidos para este acesso? (o dono sempre pode) */
  canOrders: boolean;
  /** Telas que este acesso pode usar (o dono usa todas; o funcionário, as que o dono liberou em Equipe) */
  screens: StoreScreen[];
  /** Dono da loja (só o dono cuida da Equipe) */
  isOwner: boolean;
};

type StoreCtx = {
  /** undefined = carregando; null = este acesso não é de loja */
  store: StoreInfo | null | undefined;
  /** Todas as lojas deste acesso (o dono de mais de uma loja troca na aba Loja) */
  stores: { id: string; name: string }[];
  /** Troca a loja aberta no app; a escolha fica guardada neste celular */
  choose: (storeId: string) => void;
  refresh: () => void;
};
const Ctx = createContext<StoreCtx>({ store: undefined, stores: [], choose: () => {}, refresh: () => {} });

/** Loja escolhida por último neste celular (dono de mais de uma loja) */
const CHOSEN_KEY = "loja-escolhida";
type RoleRow = { role: string; store_id: string; permissions: string[]; stores: Omit<StoreInfo, "canOrders" | "screens" | "isOwner"> | null };

export function StoreProvider({ children }: { children: ReactNode }) {
  const { session, loading } = useSession();
  const uid = session?.user.id ?? null;
  const [state, setState] = useState<{ uid: string | null; store: StoreInfo | null; stores: { id: string; name: string }[] } | undefined>(undefined);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const choose = useCallback((storeId: string) => {
    void AsyncStorage.setItem(CHOSEN_KEY, storeId).finally(() => setVersion((v) => v + 1));
  }, []);

  useEffect(() => {
    if (loading) return;
    let active = true;
    if (!uid) {
      Promise.resolve().then(() => { if (active) setState({ uid: null, store: null, stores: [] }); });
      return () => { active = false; };
    }
    // Antes o app abria só a primeira loja: o dono de várias lojas (ex.: Burger e Açaí) não tinha como ver as outras
    void Promise.all([
      supabase.from("user_roles").select("role, store_id, permissions, stores(id, name, city_id, is_open, paused_until, prep_minutes, busy_extra_minutes, busy_until, accepts_scheduled, store_hours(weekday, opens_at, closes_at))")
        .eq("profile_id", uid).in("role", ["loja_dono", "loja_funcionario"]).order("created_at"),
      AsyncStorage.getItem(CHOSEN_KEY).catch(() => null),
    ]).then(([{ data }, chosen]) => {
      if (!active) return;
      const roles = ((data ?? []) as unknown as RoleRow[]).filter((r) => r.stores);
      const seen = new Set<string>();
      const stores = roles.filter((r) => !seen.has(r.store_id) && seen.add(r.store_id))
        .map((r) => ({ id: r.store_id, name: r.stores!.name })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
      const role = roles.find((r) => r.store_id === chosen) ?? roles[0];
      const row = role?.stores ?? null;
      const screens = role ? storeScreensFor(roles, role.store_id) : [];
      setState({ uid, stores, store: row && role ? { ...row, screens, canOrders: screens.includes("pedidos"), isOwner: roles.some((r) => r.store_id === role.store_id && r.role === "loja_dono") } : null });
    });
    return () => { active = false; };
  }, [uid, loading, version]);

  const store = loading || !state || state.uid !== uid ? undefined : state.store;
  return <Ctx.Provider value={{ store, stores: state?.uid === uid ? state.stores : [], choose, refresh }}>{children}</Ctx.Provider>;
}

export const useStore = () => useContext(Ctx);

export type StoreOrder = {
  id: string; number: number; status: OrderStatus; type: OrderType; payment_method: PaymentMethod;
  subtotal_cents: number; delivery_fee_cents: number; discount_cents: number; cashback_used_cents: number; total_cents: number;
  change_for_cents: number | null; notes: string | null; created_at: string; scheduled_for: string | null;
  address_snapshot: { street?: string; number?: string; complement?: string; reference?: string; neighborhood?: string } | null;
  order_items: { id: string; quantity: number; total_cents: number; product_snapshot: { name?: string; notes?: string | null } & ItemSnapshotExtras; options_snapshot: { name: string }[] }[];
  order_events: { id: number; status: OrderStatus; at: string; note: string | null }[];
  source: string; own_delivery: boolean; delivery_code_required: boolean; order_issues: OrderIssue[];
  /** Pergunta "ainda quer o pedido?" mandada ao cliente depois do tempo de aceite */
  order_reconfirms?: OrderReconfirm;
  /** Entregador do app que aceitou (primeiro nome e hora do "Cheguei na loja"); null = ninguém aceitou ainda */
  courier?: { name: string; atStoreAt: string | null } | null;
};

/** Junta o entregador de cada pedido em andamento (mesma conta do painel da loja no computador). */
export async function withCouriers(storeId: string, orders: StoreOrder[]): Promise<StoreOrder[]> {
  const { data } = await supabase.rpc("store_order_couriers", { store: storeId });
  const by = new Map((data ?? []).map((c) => [c.order_id, { name: c.partner_name, atStoreAt: c.at_store_at }]));
  return orders.map((o) => ({ ...o, courier: by.get(o.id) ?? null }));
}

/** Pedido de entrega pronto para o entregador do app, mas ninguém aceitou ainda: não há a quem entregar. */
export const waitsCourier = (o: StoreOrder) => o.status === "pronto" && o.type === "entrega" && !o.own_delivery && !o.courier;

export const STORE_ORDER_SELECT = `id, number, status, type, payment_method, subtotal_cents, delivery_fee_cents, discount_cents, cashback_used_cents, total_cents,
  change_for_cents, notes, created_at, scheduled_for, address_snapshot, source, own_delivery, delivery_code_required,
  order_items(id, quantity, total_cents, product_snapshot, options_snapshot), order_events(id, status, at, note), order_reconfirms(asked_at, expires_at, answer), ${ORDER_ISSUES_SELECT}`;

export const itemsSummary = (o: StoreOrder) => o.order_items.map((i) => `${i.quantity}× ${i.product_snapshot?.name ?? "Item"}`).join(", ");

/** Início do dia de hoje em Goiás (UTC-3, sem horário de verão). */
export function startOfTodaySP(now = new Date()) {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return new Date(`${d}T00:00:00-03:00`).toISOString();
}

/** Minutos da cidade para aceitar e, passado o tempo, para perguntar ao cliente se ainda quer (store_pace). */
export function useAcceptMinutes(storeId: string | null | undefined) {
  const [m, setM] = useState({ cancel: 6, ask: 2 });
  useEffect(() => {
    if (!storeId) return;
    let active = true;
    void supabase.rpc("store_pace", { store: storeId }).then(({ data }) => {
      const d = data as { auto_cancel_minutes?: number; reconfirm_ask_minutes?: number } | null;
      if (active && d) setM({ cancel: Number(d.auto_cancel_minutes) || 6, ask: Number(d.reconfirm_ask_minutes ?? 2) });
    });
    return () => { active = false; };
  }, [storeId]);
  return m;
}
