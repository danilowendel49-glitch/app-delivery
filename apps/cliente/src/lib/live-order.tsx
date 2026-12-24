// Pedido ao vivo na ilha dinâmica e na tela de bloqueio do iPhone ("Atividade ao Vivo").
// - Abre quando o pedido chega na loja: na tela do pedido ou ao abrir o app com pedido em andamento.
// - Manda para o servidor o código da Atividade; o servidor atualiza a ilha a cada mudança, com o app fechado.
// - Com o app aberto, a tela do pedido também atualiza na hora (sem esperar o servidor).
// - No Android e na web não faz nada (no Android o aviso do pedido se atualiza no lugar, pelo servidor).
import { liveOrderProps, liveOrderShows, type LiveOrderInput, type LiveOrderProps } from "@app/shared";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { LiveActivity } from "expo-widgets";
import { useEffect } from "react";
import { AppState } from "react-native";
import { PedidoAoVivoActivity, liveActivitiesAvailable } from "../live/pedido-ao-vivo";
import { useSession } from "./session";
import { supabase } from "./supabase";

const MAP_KEY = "pedido-ao-vivo";
const ACTIVE = ["enviado_loja", "aceito", "em_preparo", "pronto", "coletado"] as const;

/** Qual Atividade é de qual pedido (o iPhone não guarda isso para nós). */
type Links = Record<string, string>; // order_id -> activity id
async function readLinks(): Promise<Links> {
  try {
    return JSON.parse((await AsyncStorage.getItem(MAP_KEY)) ?? "{}") as Links;
  } catch {
    return {};
  }
}
const writeLinks = (l: Links) => AsyncStorage.setItem(MAP_KEY, JSON.stringify(l)).catch(() => null);

function instances(): LiveActivity<LiveOrderProps>[] {
  try {
    return PedidoAoVivoActivity?.getInstances() ?? [];
  } catch {
    return [];
  }
}

const listening = new Set<string>();
async function sendToken(orderId: string, activity: LiveActivity<LiveOrderProps>) {
  const register = (token: string | null | undefined) => {
    if (!token) return;
    void supabase.rpc("register_live_activity", { token, order_id: orderId, sandbox: __DEV__ }).then(() => null, () => null);
  };
  register(await activity.getPushToken().catch(() => null));
  // A Apple troca o código de vez em quando: o novo também vai para o servidor
  const id = activity.getId();
  if (!listening.has(id)) {
    listening.add(id);
    activity.addPushTokenListener((e) => register(e.pushToken));
  }
}

let queue: Promise<unknown> = Promise.resolve();
/** Abre, atualiza ou termina a Atividade do pedido. Pode chamar a cada mudança; uma de cada vez. */
export function syncLiveOrder(order: LiveOrderInput): Promise<void> {
  if (!liveActivitiesAvailable || !PedidoAoVivoActivity) return Promise.resolve();
  const run = queue.then(async () => {
    if (!liveOrderShows(order.status)) return;
    const props = liveOrderProps(order);
    const links = await readLinks();
    const current = instances().find((a) => a.getId() === links[order.id]);
    if (current) {
      if (props.done) {
        await current.end("default", props).catch(() => null);
        delete links[order.id];
        await writeLinks(links);
      } else {
        await current.update(props, new Date(Date.now() + 3600_000)).catch(() => null);
        await sendToken(order.id, current);
      }
      return;
    }
    if (props.done) return;
    try {
      const started = PedidoAoVivoActivity!.start(props, `appdeliverycliente://pedido/${order.id}`, new Date(Date.now() + 3600_000));
      links[order.id] = started.getId();
      await writeLinks(links);
      await sendToken(order.id, started);
    } catch {
      // Cliente desligou "Atividades ao Vivo" nos Ajustes do iPhone, ou iPhone antigo (antes do iOS 16.1)
    }
  });
  queue = run.catch(() => null);
  return run.then(() => undefined, () => undefined);
}

/** Ao sair da conta: some com as Atividades e o servidor para de mandar. */
export async function endAllLiveOrders() {
  if (!liveActivitiesAvailable) return;
  await Promise.all(instances().map(async (a) => {
    const token = await a.getPushToken().catch(() => null);
    if (token) await supabase.rpc("unregister_live_activity", { token }).then(() => null, () => null);
    await a.end("immediate").catch(() => null);
  }));
  await AsyncStorage.removeItem(MAP_KEY).catch(() => null);
}

type Row = {
  id: string; number: number; status: LiveOrderInput["status"]; type: LiveOrderInput["type"];
  partner_at_customer_at: string | null; scheduled_for: string | null; created_at: string;
  stores: { name: string; prep_minutes: number } | null;
  order_events: { status: string; at: string }[];
};

/** Ao abrir o app (ou voltar para ele): confere os pedidos em andamento e arruma a ilha. */
async function reconcile(uid: string) {
  const { data } = await supabase.from("orders")
    .select("id, number, status, type, partner_at_customer_at, scheduled_for, created_at, stores(name, prep_minutes), order_events(status, at)")
    .eq("customer_id", uid).in("status", [...ACTIVE]).order("created_at", { ascending: false }).limit(5);
  const rows = (data ?? []) as unknown as Row[];
  for (const o of rows) await syncLiveOrder(liveInputFrom(o));
  // Atividade de pedido que já acabou (e o aviso do fim não chegou): sai da tela
  const links = await readLinks();
  const keep = new Set(rows.map((o) => links[o.id]).filter(Boolean));
  for (const a of instances()) if (!keep.has(a.getId())) await a.end("immediate").catch(() => null);
  const pruned: Links = {};
  for (const o of rows) if (links[o.id]) pruned[o.id] = links[o.id];
  await writeLinks(pruned);
}

/** Monta o que a ilha precisa a partir do pedido como o app lê do banco. */
export function liveInputFrom(o: Row): LiveOrderInput {
  return {
    id: o.id, number: o.number, status: o.status, type: o.type, store_name: o.stores?.name ?? "",
    partner_at_customer_at: o.partner_at_customer_at, scheduled_for: o.scheduled_for, created_at: o.created_at,
    accepted_at: o.order_events.filter((e) => e.status === "aceito").map((e) => e.at).sort()[0] ?? null,
    prep_minutes: o.stores?.prep_minutes ?? null,
    ready_at: o.order_events.filter((e) => e.status === "pronto").map((e) => e.at).sort()[0] ?? null,
    picked_up_at: o.order_events.filter((e) => e.status === "coletado").map((e) => e.at).sort()[0] ?? null,
  };
}

export function LiveOrderSync() {
  const { session } = useSession();
  const uid = session?.user.id ?? null;
  useEffect(() => {
    if (!uid || !liveActivitiesAvailable) return;
    void reconcile(uid).catch(() => null);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void reconcile(uid).catch(() => null);
    });
    return () => sub.remove();
  }, [uid]);
  return null;
}
